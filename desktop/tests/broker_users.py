"""MQTT 3.1.1 §§3.1–3.4, 3.8–3.9 and OpenPiste Levels 2 and 3 (§§8–20) (https://openpiste.org/).
Use an independent Paho client against the shipping TCP and WebSocket listeners.
"""

import json
from contextlib import contextmanager
from queue import Queue
from threading import Event
from uuid import uuid4

import paho.mqtt.client as mqtt


def change(app, action, **fields):
    return app.invoke("opp2_users", change={"type": action, **fields})


def provision(app):
    assert app.invoke("opp2_users")["anonymous"]
    with session() as anonymous:
        first = change(app, "create", user=dict(username="desk", role="admin", pistes=[]))
        assert anonymous[3].wait(5)
    passwords = {"desk": first["password"]}
    for name, role, pistes in [
        ("box", "machine", ["007"]),
        ("tablet", "scoresheet", ["007", "Green"]),
        ("screen", "display", ["007"]),
        ("local", "admin", ["Green"]),
    ]:
        user = dict(username=name, role=role, pistes=pistes)
        result = change(app, "create", user=user)
        assert not result["anonymous"]
        passwords[name] = result["password"]
    # This exact allowlist must survive a native app restart.
    passwords["limited"] = change(app, "create", user=dict(
        username="limited", role="scoresheet", pistes=["007"],
        topics=dict(subscribe=["apparatus/score"], publish=["scoresheet/event"]),
    ))["password"]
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
    private = "openpiste/007/software/control"
    with session(expected=4), session("tablet", "wrong", ws=True, expected=4):
        pass
    with session("screen", passwords["screen"], will=score, expected=5):
        pass
    with session("desk", passwords["desk"]) as desk:
        send(desk, other, retain=True)
        send(desk, private, retain=True)
        with session("limited", passwords["limited"], will="openpiste/007/scoresheet/control", expected=5):
            pass
        # MQTT topics are case-sensitive strings. A piste number is not an integer.
        for websocket in (False, True):
            with session("limited", passwords["limited"], ws=websocket) as client:
                topics = [f"openpiste/{piste}/apparatus/score" for piste in ("7", "07", "007", "0070", "Blue")]
                client[0].subscribe([(topic, 1) for topic in topics])
                grants = client[1].get(timeout=5)
                assert grants == [128, 128, 1, 128, 128], (topics, grants)
                for topic in topics:
                    if topic != score:
                        send(desk, topic)
                send(desk, score, b"marker")
                assert client[2].get(timeout=5) == (score, b"marker")

        with session("limited", passwords["limited"]) as limited:
            limited[0].subscribe([("openpiste/#", 1), (private, 1), (other, 1), (score, 1)])
            assert limited[1].get(timeout=5) == [1, 128, 128, 1]
            # A wildcard must not leak the retained control, a live control,
            # a nested extension of the score, or a different piste.
            for refused in (private, score + "/detail", other):
                send(desk, refused)
            send(desk, score, b"allowed")
            assert limited[2].get(timeout=5) == (score, b"allowed")
            send(limited, "openpiste/007/scoresheet/event")
            limited[0].publish("openpiste/007/scoresheet/record", b"denied", qos=1)
            assert limited[3].wait(5)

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

    with session("desk", passwords["desk"]) as desk:
        board(desk, passwords)
        with session("box", passwords["box"]) as box, session(
            "tablet", passwords["tablet"], ws=True
        ) as tablet, session("local", passwords["local"]) as local:
            box[0].subscribe("openpiste/007/software/#", qos=1)
            assert box[1].get(timeout=5) == [1]
            assert box[2].get(timeout=5) == (private, b"live")
            fresh = change(app, "rotate", username="tablet")["password"]
            assert tablet[3].wait(5)
            change(app, "edit", user=dict(username="local", role="machine", pistes=["007"]))
            assert local[3].wait(5)
            # Paho reconnect is off. These original sessions and subscriptions must survive.
            send(desk, private, b"still connected")
            assert box[2].get(timeout=5) == (private, b"still connected")
            change(app, "remove", username="box")
            assert box[3].wait(5)
        # Retained messages survive user changes. Clear this test's fixtures
        # before the real tournament reuses the same pistes.
        for topic in (private, other, "openpiste/test-cup/meta", "openpiste/test-cup/match/hidden"):
            send(desk, topic, b"", retain=True)
    with session("local", passwords["local"]) as moved:
        send(moved, score)
        moved[0].publish(control, b"denied", qos=1)
        assert moved[3].wait(5)
    with session("tablet", fresh), session("tablet", passwords["tablet"], expected=4):
        pass
    with session("box", passwords["box"], expected=4):
        pass
    for name in passwords:
        if name != "box":
            result = change(app, "remove", username=name)
    assert not result["anonymous"] and not result["users"]
    with session(expected=4):
        pass
    change(app, "anonymous")
    print("PASS broker accounts, restart, TCP/WS roles, piste isolation, rotation and revocation")

def board(desk, passwords):
    root = "openpiste/test-cup"
    cloud = "openpiste/BEL/2026/01/16/test-cup"
    send(desk, root + "/meta", b'{"name":"Cup"}', retain=True)
    send(desk, root + "/match/hidden", b'{"piste":"Green"}', retain=True)
    with session("screen", passwords["screen"], ws=True) as display:
        filters = [
            "openpiste/+/meta", "openpiste/+/+/+/+/+/meta",
            root + "/competition/#", root + "/match/+", root + "/pistes",
            root + "/officials", cloud + "/match/+", cloud + "/007/apparatus/score",
        ]
        display[0].subscribe([(topic, 1) for topic in filters])
        assert display[1].get(timeout=5) == [1] * len(filters)
        assert display[2].get(timeout=5) == (root + "/meta", b'{"name":"Cup"}')
        send(desk, root + "/pistes", b'{"pistes":["007","Green"]}')
        topic, payload = display[2].get(timeout=5)
        assert topic == root + "/pistes" and json.loads(payload)["pistes"] == ["007"]
        send(desk, root + "/competition/foil/phase/1/ranking")
        for prefix in [root, cloud]:
            send(desk, prefix + "/match/other", b'{"piste":"Green"}')
            send(desk, prefix + "/match/current", b'{"piste":"007"}')
            assert display[2].get(timeout=5) == (prefix + "/match/current", b'{"piste":"007"}')
        send(desk, cloud + "/007/apparatus/score")
        assert display[2].get(timeout=5) == (cloud + "/007/apparatus/score", b"live")
    print("PASS read-only board discovery, scoped local and federation feeds")


def setup_tablet(app):
    """Provision a tablet through the visible organizer, then sign in over WebSocket."""
    from desktop import wait_for

    app.click("Venue")
    app.click("Review", 'a[aria-label="Scoring machines"]')
    app.click("OpenPiste")
    wait_for("anonymous broker", lambda: app.js("""
        const label = [...document.querySelectorAll('summary')].find(el =>
            el.innerText.includes('Broker users') && el.innerText.includes('Anonymous access'));
        if (!label) return false;
        label.click();
        return true;
    """))
    app.click("Add user")
    dialog = '[role="dialog"]'
    wait_for("account editor", lambda: app.js("""
        const form = document.querySelector('[role="dialog"]');
        if (!form || !form.contains(document.activeElement)) return false;
        const field = [...form.querySelectorAll('input')].find(input =>
            [...input.labels].some(label => label.textContent.trim() === 'Username'));
        if (!field) return false;
        field.value = 'ref-tablet';
        field.dispatchEvent(new Event('input', {bubbles:true}));
        return true;
    """))
    for piste in ["007", "Green"]:
        app.click(piste, dialog + " label")
    wait_for("expand scoresheet", lambda: app.js("""
        const group = document.querySelector('button[aria-label="scoresheet/#"]');
        if (!group) return false;
        group.click();
        return true;
    """))
    wait_for("restrict scoresheet", lambda: app.js("""
        const box = name => document.querySelector('[aria-label="' + name + '"]');
        const control = box('PUBLISH scoresheet/control');
        if (!control?.checked || !box('PUBLISH apparatus/#')?.disabled) return false;
        control.click();
        return true;
    """))
    app.click("Preview · OPP2", dialog + " summary")
    wait_for("effective topics", lambda: app.js("""
        const preview = document.querySelector('[role=dialog] details[open]').innerText;
        return ['007', 'Green'].every(p => preview.includes('openpiste/'+p+'/scoresheet/event'))
            && !preview.includes('scoresheet/control') && !preview.includes('scoresheet/#');
    """))
    app.click("Add user", dialog + " button")
    password = wait_for("one-time password", lambda: app.js(
        "return document.querySelector('[role=dialog] [role=status]') && document.querySelector('[role=dialog] code')?.textContent"
    ))
    app.click("Hide password", dialog + " button")
    with session("ref-tablet", password, ws=True) as tablet:
        tablet[0].subscribe([(f"openpiste/{p}/software/#", 1) for p in ["007", "Green", "Blue"]])
        assert tablet[1].get(timeout=5) == [1, 1, 128]
        wait_for("connected tablet", lambda: app.js("""
            return [...document.querySelectorAll('tr')].some(row =>
                row.innerText.includes('ref-tablet') && row.innerText.includes('Connected'));
        """))
        assert app.js("return !document.body.innerText.includes(arguments[0])", password)
        send(tablet, "openpiste/Green/scoresheet/event")
        tablet[0].publish("openpiste/Green/scoresheet/control", b"denied", qos=1)
        assert tablet[3].wait(5)
    print("PASS organizer account dialog, multi-piste selection and connected tablet")
