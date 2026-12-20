"""Native Linux desktop integration and tournament release checks."""

import json
import sys
from contextlib import closing
from pathlib import Path

import broker_users
from apparatus import Apparatus, Peer
from desktop import Desktop, wait_for

binary, fixture = sys.argv[1:]
seed = json.loads(Path(fixture).read_text())
cup = seed["tournament"]
tournament = cup["id"]


def bridge(app):
    config = {
        "url": "mqtt://127.0.0.1:1884",
        "country": "BEL",
        "startDate": cup["starts"],
        "tournamentId": tournament,
        "forwardLevel2": True,
    }

    def status():
        return app.invoke("opp2_bridge_status")

    assert status()["state"] == "disconnected"
    with closing(Peer(1884, "openpiste/#", "federation")) as federation:
        app.invoke("opp2_bridge_start", config=config)
        wait_for("bridge connection", lambda: status()["state"] == "connected")
        # Changing authentication must leave this live federation connection up.
        broker_users.change(app, "create", user=dict(username="tv", role="display", pistes=[]))
        broker_users.change(app, "remove", username="tv")
        broker_users.change(app, "anonymous")
        assert status()["state"] == "connected"
        with closing(Apparatus("Blue")) as box:
            prefix = f"openpiste/BEL/2026/01/16/{tournament}/Blue/apparatus/"
            box.send("clock", time_ms=123000, running=False)
            federation.receive(prefix + "clock", lambda m: m["time_ms"] == 123000)
            app.invoke("opp2_bridge_stop")
            assert status()["state"] == "disconnected"
            box.send("clock", time_ms=99000, running=False)
            try:
                federation.receive(prefix + "clock", lambda m: m["time_ms"] == 99000, timeout=1)
            except TimeoutError:
                pass
            else:
                raise AssertionError("Stopped bridge kept forwarding")
    print("PASS Federation bridge start, status, forwarded clock and stop")


def log(app):
    return app.invoke("vault_log_all", competitionId=tournament)


def seed_cup(app):
    app.js("localStorage.setItem('fency-local', JSON.stringify([arguments[0]]))", cup)
    app.js("location.reload()")


def open_cup(app):
    app.click(cup["name"], "a")
    app.click("Senior Men’s Foil")
    app.click("Pools")


def ready(app):
    wait_for("embedded broker", lambda: app.invoke("opp2_status")["state"] == "listening")


with Desktop(binary) as app:
    ready(app)
    passwords = broker_users.provision(app)

with Desktop(binary) as app:
    ready(app)
    broker_users.check(app, passwords)
    bridge(app)
    app.invoke("vault_log_append", competitionId=tournament, entries=seed["entries"])
    seed_cup(app)
    open_cup(app)
    with closing(Apparatus("007")) as foil, closing(Apparatus("Green")) as sabre:
        foil.request()
        sabre.request()
        first = foil.assignment("pool", confirm=False)
        other, _ = sabre.assignment("pool")
        assert set(foil.pair) == {"foil1", "foil2"}
        assert set(sabre.pair) == {"sabre1", "sabre2"}
        foil.request()
        retried = foil.assignment("pool")
        assert first[1]["match"] == retried[1]["match"] and set(foil.pair) == {"foil1", "foil2"}
        # An old identity from another piste must never commit a result.
        before_mismatch = log(app)
        foil.send("fencers", left=other["left"], right=other["right"])
        foil.send("score", right={"score": 5, "status": "V"}, left={"score": 1, "status": "D"})
        foil.end("NAK")
        assert log(app) == before_mismatch, "Wrong fencers changed the tournament"
        people, _ = retried
        foil.send("fencers", left=people["left"], right=people["right"])
        foil.fence(card=True)
        saved = log(app)
        assert any(
            isinstance(entry["value"], dict)
            and entry["value"].get("colour") == "yellow"
            and entry["value"].get("fencer") == "foil2"
            for entry in saved
        ), "Missing penalty"
        foil.end()
        assert log(app) == saved, "Repeated END wrote twice"
        sabre.fence(3, loser=1, withdrawal=True)
        assert any(entry["value"] == "withdrew" for entry in log(app)), "Missing withdrawal"
        print(
            "PASS concurrent assignments, retry, wrong pair rejection, score, card, withdrawal and duplicate END"
        )
        foil.request("PREV")
        foil.assignment("pool")
        assert set(foil.pair) == {"foil1", "foil2"}
        corrected = foil.fence(loser=3, card=True)
        assert corrected["bouts"][0]["result"]["left_score"] == 3
        print("PASS explicit score correction")
    # The device reboots with a fresh sequence counter.
    with closing(Apparatus("007")) as foil:
        foil.request()
        foil.assignment("pool")
        second = set(foil.pair)
        assert "foil0" in second
        foil.fence()
    before_restart = log(app)

# Start a new native process with the same on-disk vault.
with Desktop(binary) as app:
    ready(app)
    assert log(app) == before_restart
    open_cup(app)
    with closing(Apparatus("007")) as foil:
        foil.request()
        foil.assignment("pool")
        assert "foil0" in foil.pair and set(foil.pair) != second
        record = foil.fence()
        assert len(record["bouts"]) == 3 and all(b.get("result") for b in record["bouts"])
        print("PASS device and desktop restarts, persisted pool completion")
        app.click("Direct elimination")
        app.click("Create tableau")
        app.set_field("Semi-finals", "Referee", "Morgan")
        app.set_field("Semi-finals", "Piste", "007")
        foil.request()
        people, match = foil.assignment("DE")
        assert people["common"]["referee"]["name"] == "Morgan", people
        assert set(foil.pair) == {"foil1", "foil2"}
        foil.fence(15, loser=8)
        app.round_complete("Semi-finals")
        app.set_field("Final", "Piste", "007")
        app.set_field("Final", "Referee", "Rae")
        app.set_field("Final", "Piste", "Green")
        with closing(Apparatus("Green")) as final:
            final.request()
            people, match = final.assignment("DE")
            assert people["common"]["referee"]["name"] == "Rae", people
            assert set(final.pair) == {"foil0", "foil1"}
            final.fence(15, loser=9)
        app.round_complete("Final")
        app.click("Results")
        wait_for(
            "winner",
            lambda: app.js("""
            const first = document.querySelector('section[aria-labelledby="results"] tbody tr');
            return first && first.innerText.toUpperCase().includes('WEST');
        """),
        )
        print("PASS pool to semifinals, moved final, referee assignment and champion")

with Desktop(binary) as app:
    ready(app)
    app.click(cup["name"], "a")
    broker_users.setup_tablet(app)
