"""取れる action の一覧 GET /players/{id}/actions(issue 8)。available・reason は check_command と一致する。"""
from fastapi.testclient import TestClient

from ecologrid.api.main import create_app
from ecologrid.api.settings import Settings
from ecologrid.core.commands import check_command
from ecologrid.core.grid import DIRS
from ecologrid.core.messages import COMMAND_TYPES

P = "/api/v1"


def make(**kw):
    s = Settings(**{"regions_x": 2, "regions_y": 2, "autotick": False, **kw})
    return TestClient(create_app(s))


def join(c, name="alice"):
    j = c.post(f"{P}/players", json={"name": name}).json()
    return j["player_id"], {"Authorization": f"Bearer {j['token']}"}


def _setup(c):
    pid, h = join(c)
    game = c.app.state.game
    ent = game.world.player_entity(pid)
    ent.wakefulness = ent.wakefulness_max * 0.8                 # 眠りに落ちないように
    region = game.world.regions[game.world.players[pid].region]
    return pid, h, game, ent, region


def _get(c, pid, h):
    r = c.get(f"{P}/players/{pid}/actions", headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def _by_name(j):
    return {(a["name"], a["args"].get("dir")): a for a in j["actions"]}


def _send(c, pid, h, game, n, ctype, **args):
    r = c.post(f"{P}/players/{pid}/commands", headers=h, json={"command_id": f"c{n}", "type": ctype, "args": args})
    assert r.status_code == 202, r.text
    game.step()


def test_actions_list_every_command_but_respawn_and_move_per_direction():
    with make() as c:
        pid, h, game, ent, region = _setup(c)
        j = _get(c, pid, h)
        assert set(j) >= {"world_id", "tick", "state", "actions"} and "awake" in j["state"]
        names = [a["name"] for a in j["actions"]]
        assert "respawn" not in names
        assert set(names) == set(COMMAND_TYPES) - {"respawn"}
        moves = [a for a in j["actions"] if a["name"] == "move"]
        assert [a["args"]["dir"] for a in moves] == list(DIRS)
        acts = _by_name(j)
        assert acts[("move", "n")]["label"] == "Move north" and acts[("sleep", None)]["label"] == "Sleep"
        assert acts[("cancel_sleep", None)]["label"] == "Cancel sleep"
        for a in j["actions"]:
            assert set(a) == {"name", "args", "label", "available", "reason"}
            assert a["available"] is (a["reason"] is None)


def test_available_and_reason_match_check_command():
    with make() as c:
        pid, h, game, ent, region = _setup(c)
        for step in range(3):                                   # 普段・入眠体制・休憩中のそれぞれで一致する
            j = _get(c, pid, h)
            for a in j["actions"]:
                assert a["reason"] == check_command(ent, region, a["name"], a["args"]), (step, a)
            if step == 0:
                _send(c, pid, h, game, 1, "sleep")
            elif step == 1:
                _send(c, pid, h, game, 2, "cancel_sleep")
                _send(c, pid, h, game, 3, "rest")


def test_stance_actions_follow_the_stance():
    with make() as c:
        pid, h, game, ent, region = _setup(c)
        acts = _by_name(_get(c, pid, h))
        assert acts[("sleep", None)]["available"] is True
        assert acts[("cancel_sleep", None)]["reason"] == "not_in_stance"
        _send(c, pid, h, game, 1, "sleep")
        j = _get(c, pid, h)
        acts = _by_name(j)
        assert "sleep_stance" in j["state"]
        assert acts[("sleep", None)]["reason"] == "already" and acts[("cancel_sleep", None)]["available"] is True
        assert acts[("move", "n")]["reason"] == "sleep_stance" and acts[("wait", None)]["available"] is True


def test_actions_require_own_token_and_live_player():
    with make() as c:
        pid, h, game, ent, region = _setup(c)
        pid2, h2 = join(c, "bob")
        assert c.get(f"{P}/players/{pid}/actions", headers=h2).status_code == 403
        assert c.get(f"{P}/players/{pid}/actions").status_code == 401
        region.remove(ent, "death")
        game.world._update_players()
        assert c.get(f"{P}/players/{pid}/actions", headers=h).status_code == 409
