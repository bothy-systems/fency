"""Independent scoring machine peer. Source: OpenPiste Level 2, §§9, 13–17, 24–27.
https://openpiste.org/ — MQTT 3.1.1, QoS 1. No Fency protocol implementation imports.
"""

import json
import queue
import subprocess
import time
from collections import defaultdict
from threading import Event

import paho.mqtt.client as mqtt


class Peer:
    def __init__(self, port, topics, client_id):
        self.client = mqtt.Client(client_id=client_id, protocol=mqtt.MQTTv311)
        self.frames = defaultdict(queue.Queue)
        ready = Event()
        self.client.on_subscribe = lambda *args: ready.set()
        self.client.on_message = lambda _, __, msg: self.frames[msg.topic].put(msg)
        self.client.connect("127.0.0.1", port)
        self.client.subscribe(topics, qos=1)
        self.client.loop_start()
        if not ready.wait(5):
            self.close()
            raise TimeoutError(f"SUBACK {topics}")

    def close(self):
        self.client.disconnect()
        self.client.loop_stop()

    def receive(self, topic, accept=lambda body: True, timeout=10, raw=False):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            try:
                frame = self.frames[topic].get(timeout=max(0, deadline - time.monotonic()))
            except queue.Empty:
                break
            if frame.payload:
                body = json.loads(frame.payload)
                if accept(body):
                    return (body, frame.payload) if raw else body
        raise TimeoutError(f"Waiting for {topic}")


class Apparatus(Peer):
    def __init__(self, piste):
        self.root = f"openpiste/{piste}/"
        self.software = self.root + "software/"
        self.seq = 0
        super().__init__(1883, self.software + "#", "machine-" + piste)
        self.send("connection", online=True, device="Test apparatus")
        self.send("state", state="W")

    def close(self):
        if self.client.is_connected():
            self.send("connection", online=False)
        super().close()

    def send(self, topic, **fields):
        self.seq += 1
        message = dict(protocol="OPP2", version="1.0", seq=self.seq, **fields)
        info = self.client.publish(
            self.root + "apparatus/" + topic, json.dumps(message), qos=1, retain=topic != "control"
        )
        info.wait_for_publish(timeout=5)
        assert info.is_published(), topic

    def request(self, command="NEXT"):
        self.send("control", command=command)

    def assignment(self, phase, confirm=True):
        people, names_wire = self.receive(self.software + "fencers", raw=True)
        match, match_wire = self.receive(self.software + "match", raw=True)
        assert match["phase_type"] == phase, match
        self.pair = tuple(people[side]["fencer"]["id"] for side in ("right", "left"))
        assert all(self.pair) and self.pair[0] != self.pair[1], people
        wire = b"\n".join(
            [
                (self.software + "fencers").encode(),
                names_wire,
                (self.software + "match").encode(),
                match_wire,
            ]
        )
        decoded = subprocess.check_output(["/compat/receiver"], input=wire).decode().splitlines()
        assert decoded == [*self.pair, match["competition"], phase, str(match["match"])], decoded
        if confirm:
            for topic, body in [("fencers", people), ("match", match)]:
                self.send(
                    topic,
                    **{
                        k: v
                        for k, v in body.items()
                        if k not in ("version", "protocol", "ts", "seq")
                    },
                )
        return people, match

    def end(self, expected="ACK"):
        self.request("END")
        reply = self.receive(self.software + "control")
        assert reply["command"] == expected, reply

    def fence(self, target=5, loser=2, card=False, withdrawal=False):
        self.send("state", state="F")
        right_wins = self.pair[0] < self.pair[1]
        winner = {"score": target, "status": "V"}
        defeated = {"score": loser, "status": "A" if withdrawal else "D", "yellow_card": card}
        right, left = (winner, defeated) if right_wins else (defeated, winner)
        self.send("score", right=right, left=left, priority="N")
        self.send("state", state="E")
        self.end()

        def recorded(record):
            return "active_bout" not in record and any(
                (bout["right"]["id"], bout["left"]["id"]) == self.pair
                and bout.get("result")
                and bout["result"]["right_score"] == right["score"]
                and bout["result"]["left_score"] == left["score"]
                for bout in record["bouts"]
            )

        record = self.receive(self.software + "record", recorded)
        self.send("state", state="W")
        return record
