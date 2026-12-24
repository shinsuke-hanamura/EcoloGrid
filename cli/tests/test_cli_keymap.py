"""キーの表(keymap.py)と、ホットキー・Help の「Keys」・最下行・サイドパネルの操作の一致(issue 4)。"""
import pytest

from ecologrid_cli import keymap, panel
from ecologrid_cli.pages import HelpPage
from ecologrid_cli.play import dispatch_key, key_to_command
from ecologrid_cli.render import FOOTERS, render
from ecologrid_cli.view import WorldView
from test_cli_view_render import ent, snap


def _view():
    rows = ["." * 32 for _ in range(32)]
    v = WorldView()
    v.player_id, v.me_id, v.my_name = "pid", "me", "Zed"
    v.load(snap([ent("me", "Player", 10, 10, hydration=50, energy=50, health=50, player_id="pid")], rows))
    v.tick_interval_ms = 50
    return v


def test_keymap_has_no_duplicate_keys_and_known_kinds():
    keys = [k.key for k in keymap.KEYMAP]
    assert len(keys) == len(set(keys))
    assert {k.kind for k in keymap.KEYMAP} <= {"move", "command", "panel", "toggle", "quit"}
    for k in keymap.KEYMAP:
        assert (k.kind in ("move", "command")) == (k.command is not None)
        assert (k.kind == "panel") == (k.page is not None)
        if k.page:
            assert k.page in panel.PAGES                       # 開くページは、登録されている


def test_hotkeys_come_from_the_table():
    for k in keymap.KEYMAP:
        if k.command:
            assert key_to_command(k.key) == k.command == keymap.HOTKEYS[k.key]
    assert key_to_command("w") == ("move", {"dir": "n"}) and key_to_command(" ") == ("wait", {})
    assert key_to_command("q") is None and key_to_command("h") is None


def test_every_shown_key_appears_in_help_keys_and_in_the_detailed_footer():
    help_text = "\n".join(HelpPage().body(_view(), 34, False))
    full = FOOTERS[0]
    for k in keymap.shown():
        assert f" {k.label}" in help_text and k.desc in help_text, k
        assert f"{k.label}:{k.desc}" in full, k
    # 隠す別名(スペースキー)は、表示しない。group は、1 行にまとまる
    assert [k.key for k in keymap.shown() if k.group == "wait"] == ["."]
    assert sum(1 for l in keymap.help_key_lines() if "wasd/arrows" in l) == 1


def test_footer_variants_are_ordered_from_detailed_to_short_and_fit_their_widths():
    widths = [len(f) for f in FOOTERS]
    assert widths == sorted(widths, reverse=True) and widths[0] == len(FOOTERS[0]) > 100
    for cols in (40, 50, 80, 100, 120):
        out = render(_view(), cols=cols, rows=30).split("\n")
        assert len(out[-1]) <= cols and "h:help" in out[-1] and "q:quit" in out[-1]      # どの幅でも、h と q は分かる
    assert "t:time/tick" in render(_view(), cols=130, rows=30)          # 詳しい候補は、幅 124 桁以上のとき


def test_dispatch_key_follows_the_table():
    class Sess:
        def __init__(self, v):
            self.view, self.sent = v, []

        def send(self, t, **a):
            self.sent.append((t, a))
            return "queued"

    s = Sess(_view())
    assert dispatch_key(s, "e") == "queued" and dispatch_key(s, "w") == "queued" and dispatch_key(s, " ") == "queued"
    assert s.sent == [("eat", {}), ("move", {"dir": "n"}), ("wait", {})]
    assert dispatch_key(s, "q") == "quit" and dispatch_key(s, "?") == ""
    assert dispatch_key(s, "t") == "handled" and s.view.time_format == "tick"            # 表示の切り替え
    assert dispatch_key(s, "h") == "handled" and s.view.panel.page == "help"            # h: Help を開く
    assert dispatch_key(s, "c") == "handled" and s.view.panel.page == "config"          # Help から c: Config へ切り替わる
    s.view.panel.sub = "menu"


def test_h_and_c_switching_and_closing_rules():
    class Sess:
        def __init__(self, v):
            self.view = v

        def send(self, *a, **k):
            return "queued"

    v = _view()
    s = Sess(v)
    dispatch_key(s, "h")                                   # 開く
    assert v.panel.page == "help"
    assert panel.handle_key(v, s, "ESC") is True and v.panel.page is None     # Esc で閉じる(Help)
    dispatch_key(s, "h")
    dispatch_key(s, "h")
    assert v.panel.page is None                            # h をもう一度で閉じる
    dispatch_key(s, "c")
    assert v.panel.page == "config" and v.panel.sub == "menu" and panel.captures_input(v)
    panel.handle_key(v, s, "h")                            # 項目の選択で h: Help へ
    assert v.panel.page == "help" and not panel.captures_input(v)
    dispatch_key(s, "c")
    panel.handle_key(v, s, "c")                            # 項目の選択で c: 閉じる
    assert v.panel.page is None
    dispatch_key(s, "c")
    panel.handle_key(v, s, "1")                            # 入力中は、h・c・q も文字(切り替わらない)
    for ch in "hcq":
        panel.handle_key(v, s, ch)
    assert v.panel.page == "config" and v.panel.sub == "name" and v.panel.buf == "hcq"
    panel.handle_key(v, s, "ESC")                          # Esc は 1 つ戻る(入力中 → 項目の選択 → 閉じる)
    assert v.panel.sub == "menu"
    panel.handle_key(v, s, "ESC")
    assert v.panel.page is None


def test_game_keys_still_work_while_help_is_open():
    v = _view()
    panel.toggle(v, "help")
    assert not panel.captures_input(v)
    assert panel.handle_key(v, None, "e") is False         # Help は、ゲームのキーを受け取らない(そのまま効く)


def test_temporary_sleep_hotkeys_are_gone_and_actions_page_key_is_in_the_table():
    """issue 8: 仮のホットキー l・L は外し、Actions ページ(_)の番号に移した。"""
    assert key_to_command("l") is None and key_to_command("L") is None
    labels = {k.label: k.desc for k in keymap.shown()}
    assert "l" not in labels and "L" not in labels and labels["_"] == "actions"
    help_text = "\n".join(HelpPage().body(_view(), 34, False))
    assert " _ " in help_text and " l " not in help_text
    assert keymap.ACTION_SLOTS["1"] == ("sleep", {}) and keymap.ACTION_SLOTS["2"] == ("cancel_sleep", {})
    assert keymap.key_hint("cancel_sleep") == "_ then 2" and keymap.key_hint("eat") == "e"
    assert keymap.key_hint("nope") is None


class _Sess:
    def __init__(self, v):
        self.view, self.sent = v, []

    def send(self, t, **a):
        self.sent.append((t, a))
        return "queued"


def test_actions_page_opens_with_underscore_and_digits_run_the_slots():
    v = _view()
    s = _Sess(v)
    v.actions = [{"name": "sleep", "args": {}, "label": "Sleep", "available": True, "reason": None},
                 {"name": "cancel_sleep", "args": {}, "label": "Cancel sleep", "available": False,
                  "reason": "not_in_stance"}]
    dispatch_key(s, "_")
    assert v.panel.page == "actions" and not panel.captures_input(v) and v.actions_stale
    body = "\n".join(panel.PAGES["actions"].body(v, 34, False))
    assert " 1) Sleep" in body and " 2) Cancel sleep (unavailable: not_in_stance)" in body
    colored = "\n".join(panel.PAGES["actions"].body(v, 34, True))
    assert "\x1b[2m 2) Cancel sleep (not_in_stance)\x1b[0m" in colored          # 取れない action は、薄く
    v.actions_stale = False
    assert panel.handle_key(v, s, "1") is True and s.sent == [("sleep", {})]
    assert v.panel.page == "actions" and v.panel.msg == "Sent: Sleep" and v.actions_stale   # 開いたまま、取り直す
    assert panel.handle_key(v, s, "2") is True and s.sent[-1] == ("cancel_sleep", {})   # 取れない表示でも送る(判定はサーバ)
    assert panel.handle_key(v, s, "9") is True and len(s.sent) == 2                 # 空の番号: 何も起こらない
    assert panel.handle_key(v, s, "e") is False                                     # 他のキーは、ゲームに通す
    assert panel.handle_key(v, s, "ESC") is True and v.panel.page is None
    dispatch_key(s, "_")
    dispatch_key(s, "_")
    assert v.panel.page is None                                                     # _ をもう一度で閉じる


def test_swapping_the_slot_table_changes_the_page_and_the_digit_keys(monkeypatch):
    v = _view()
    s = _Sess(v)
    monkeypatch.setattr(keymap, "ACTION_SLOTS", {"1": ("rest", {}), "3": ("move", {"dir": "e"})})
    v.actions = [{"name": "rest", "args": {}, "label": "Rest", "available": True, "reason": None},
                 {"name": "move", "args": {"dir": "e"}, "label": "Move east", "available": True, "reason": None}]
    panel.open_page(v, "actions")
    body = panel.PAGES["actions"].body(v, 34, False)
    assert body[:2] == [" 1) Rest", " 3) Move east"]
    panel.handle_key(v, s, "3")
    panel.handle_key(v, s, "2")
    assert s.sent == [("move", {"dir": "e"})]
