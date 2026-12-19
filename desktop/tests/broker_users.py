"""MQTT 3.1.1 §§3.1–3.4, 3.8–3.9 and OpenPiste Level 2 (https://openpiste.org/).
Use an independent Paho client against the shipping TCP and WebSocket listeners.
"""

from contextlib import contextmanager
from queue import Queue
from threading import Event
from uuid import uuid4

import paho.mqtt.client as mqtt


def change(app, action, **fields):
    return app.invoke("opp2_users", change={"type": action, **fields})


def provision(app):
    assert app.invoke("opp2_users")["anonymous"]
    try:
        change(app, "create", user=dict(username="unsafe", role="admin", pistes=[]))
    except RuntimeError:
        pass
    else:
        raise AssertionError("Access changed with active sessions")
    app.invoke("opp2_disconnect")
    passwords = {}
    for name, role, pistes in [
        ("desk", "admin", []),
        ("box", "machine", ["007"]),
        ("tablet", "scoresheet", ["007", "Green"]),
        ("screen", "display", ["007"]),
        ("local", "admin", ["Green"]),
    ]:
        user = dict(username=name, role=role, pistes=pistes)
        result = change(app, "create", user=user)
        assert not result["anonymous"]
        passwords[name] = result["password"]
    assert len(set(passwords.values())) == len(passwords)
    return passwords


@contextmanager
def session(name=None, password=None, ws=False, expected=0, will=None):
    client = mqtt.Client(
        client_id=uuid4().hex, transport="websockets" if ws else "tcp",
        protocol=mqtt.MQTTv311, reconnect_on_failure=False,
    )
    if name:
        client.username_pw_set(name, password)
    if will:
        client.will_set(will, "will", qos=1, retain=True)
    replies, frames, closed = Queue(), Queue(), Event()
    client.on_connect = lambda _, __, ___, code: replies.put(code)
    client.on_disconnect = lambda *_: closed.set()
    client.on_subscribe = lambda _, __, ___, grants: replies.put(list(grants))
    client.on_message = lambda _, __, msg: frames.put((msg.topic, msg.payload))
    client.connect("127.0.0.1", 9001 if ws else 1883)
    client.loop_start()
    try:
        assert replies.get(timeout=5) == expected, name
        yield client, replies, frames, closed
    finally:
        client.disconnect()
        client.loop_stop()


def send(peer, topic, payload=b"live", retain=False):
    info = peer[0].publish(topic, payload, qos=1, retain=retain)
    info.wait_for_publish(timeout=5)
    assert info.is_published(), topic


def check(app, passwords):
    assert app.invoke("opp2_users")["password"] is None
    score = "openpiste/007/apparatus/score"
    control = "openpiste/Green/scoresheet/control"
    other = "openpiste/Blue/apparatus/score"
    private = "openpiste/007/software/record"
    with session(expected=4), session("tablet", "wrong", ws=True, expected=4):
        pass
    with session("screen", passwords["screen"], will=score, expected=5):
        pass
    with session("desk", passwords["desk"]) as desk:
        send(desk, other, retain=True)
        send(desk, private, retain=True)
        with session("tablet", passwords["tablet"], ws=True) as tablet, session(
            "screen", passwords["screen"]
        ) as screen, session("box", passwords["box"]) as box:
            for peer in (tablet, screen):
                peer[0].subscribe([("openpiste/#", 1), (other, 1)])
                assert peer[1].get(timeout=5) == [1, 128]
            assert tablet[2].get(timeout=5) == (private, b"live")
            send(desk, other)
            send(box, score)
            # FIFO marker proves neither replay nor live traffic leaked.
            for peer in (tablet, screen):
                assert peer[2].get(timeout=5) == (score, b"live")
            desk[0].subscribe("openpiste/+/scoresheet/#", qos=1)
            assert desk[1].get(timeout=5) == [1]
            send(tablet, control)
            assert desk[2].get(timeout=5) == (control, b"live")
            for peer, topic in [(screen, score), (tablet, score), (box, other)]:
                peer[0].publish(topic, b"denied", qos=1, retain=True)
                assert peer[3].wait(5), topic
        with session("local", passwords["local"]) as local:
            send(local, control)
            local[0].publish(score, b"denied", qos=1, retain=True)
            assert local[3].wait(5)
        desk[0].subscribe("openpiste/007/apparatus/#", qos=1)
        assert desk[1].get(timeout=5) == [1]
        assert desk[2].get(timeout=5) == (control, b"live")
        send(desk, score, b"marker")
        assert desk[2].get(timeout=5) == (score, b"marker")

    app.invoke("opp2_disconnect")
    fresh = change(app, "rotate", username="tablet")["password"]
    change(app, "edit", user=dict(username="local", role="machine", pistes=["007"]))
    change(app, "remove", username="box")
    app.invoke("opp2_host")
    with session("local", passwords["local"]) as moved:
        send(moved, score)
        moved[0].publish(control, b"denied", qos=1)
        assert moved[3].wait(5)
    with session("tablet", fresh), session("tablet", passwords["tablet"], expected=4):
        pass
    with session("box", passwords["box"], expected=4):
        pass
    app.invoke("opp2_disconnect")
    for name in passwords:
        if name != "box":
            result = change(app, "remove", username=name)
    assert not result["anonymous"] and not result["users"]
    app.invoke("opp2_host")
    with session(expected=4):
        pass
    app.invoke("opp2_disconnect")
    change(app, "anonymous")
    app.invoke("opp2_host")
    print("PASS broker accounts, restart, TCP/WS roles, piste isolation, rotation and revocation")
