"""コマンドの受理の判定を、1 つの関数にまとめる(check_command)。Region のコマンド処理と、
呼び出し画面(Actions ページ)用の API(GET /players/{id}/actions)が使う。

**受理したら、意味のある結果になるコマンドだけを受理する**(何も起こらないコマンドは、理由を付けて拒否する)。
副作用はない(状態を変えない)。

拒否の理由:
    止めている状態の名前   asleep・unconscious・sleep_stance など(登録表 core/state.py の actions が False の状態)
    unknown_command        知らない種類
    exhausted              スタミナ不足(move・eat・drink)
    bad_dir                move の方向が不正
    sleep_disabled         この Player は、睡眠が無効
    unsafe                 安全でないので、sleep できない(戦闘中・落下中)
    already                すでにその体制(sleep など、体制に入る action)・すでに休憩中(rest)
    not_in_stance          その体制ではないので、解除できない(cancel_sleep など)
    no_prey                足元に食べられる獲物がない(eat)
    no_water               隣に水がない(drink)
実行して初めて分かる理由(unsafe(rest))は、実行側(Region)が返す。
move の壁・水の判定はしない(受理の後、次に動ける tick に実行するので、受理と実行の時がずれる。TODO)。
"""
from typing import Any, Dict, List, Optional

from .grid import DIRS
from .messages import COMMAND_TYPES
from .state import CANCEL_ACTIONS, ENTER_ACTIONS


def check_command(p, region, ctype: str, args: Optional[Dict[str, Any]] = None) -> Optional[str]:
    """拒否の理由。受理できれば None。副作用はない(状態を変えない)。"""
    blocker = p.blocking_state(ctype)           # 眠っている・体制などが、その action を止めている
    if blocker is not None:
        return blocker
    if ctype not in COMMAND_TYPES:
        return "unknown_command"
    sp = p.spec
    cost = {"move": sp.stamina_cost_move, "eat": sp.stamina_cost_eat, "drink": sp.stamina_cost_drink}.get(ctype)
    if cost is not None and p.stamina < cost:
        return "exhausted"
    if ctype == "move" and (args or {}).get("dir") not in DIRS:
        return "bad_dir"
    if ctype == "sleep":
        if not p.sleep_enabled(region):
            return "sleep_disabled"
        if not p.is_safe():
            return "unsafe"
    # 以下は、受理しても何も起こらない場合(意味のある結果にならない)
    if ctype in ENTER_ACTIONS and dict.get(p.state, ENTER_ACTIONS[ctype], False):
        return "already"
    if ctype in CANCEL_ACTIONS and not dict.get(p.state, CANCEL_ACTIONS[ctype], False):
        return "not_in_stance"
    if ctype == "rest" and p.resting:
        return "already"
    if ctype == "eat" and not p.prey_here(region):
        return "no_prey"
    if ctype == "drink" and not region.adjacent_water(p.grid_position):
        return "no_water"
    return None


# --- 取れる action の一覧(呼び出し画面(Actions ページ)・GUI 用。GET /players/{id}/actions) ---
# 表示名(英語。クライアントに共通)。ない種類は、名前から作る(例: cancel_rest → "Cancel rest")
ACTION_LABELS: Dict[str, str] = {"move": "Move", "eat": "Eat", "drink": "Drink", "rest": "Rest", "wait": "Wait",
                                 "sleep": "Sleep", "cancel_sleep": "Cancel sleep"}
DIR_LABELS: Dict[str, str] = {"n": "north", "s": "south", "w": "west", "e": "east"}
LISTED_EXCLUDE = ("respawn",)        # 生きている間の一覧には出さない(死亡中は、API が 409 を返す)


def action_label(ctype: str, args: Optional[Dict[str, Any]] = None) -> str:
    base = ACTION_LABELS.get(ctype) or ctype.replace("_", " ").capitalize()
    if ctype == "move" and args and args.get("dir") in DIR_LABELS:
        return f"{base} {DIR_LABELS[args['dir']]}"
    return base


def action_entries(p, region) -> List[Dict[str, Any]]:
    """コマンドの種類ごとの、取れるか(available)と、取れない理由(reason)。move は方向ごと。
    available・reason は check_command の結果そのもの(別の判定は持たない)。"""
    out: List[Dict[str, Any]] = []
    for ctype in COMMAND_TYPES:
        if ctype in LISTED_EXCLUDE:
            continue
        for args in ([{"dir": d} for d in DIRS] if ctype == "move" else [{}]):
            reason = check_command(p, region, ctype, args)
            out.append({"name": ctype, "args": args, "label": action_label(ctype, args),
                        "available": reason is None, "reason": reason})
    return out
