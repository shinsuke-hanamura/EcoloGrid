"""クライアント側のローカル世界モデル。snapshot で初期化し、events を適用して追従する。"""
from collections import deque
from typing import Deque, Dict, Iterable, List, Optional, Tuple

XY = Tuple[int, int]

# 描画の優先順位(セルに複数いるとき、先頭ほど優先)
STATE_EVENTS = {"fell_asleep": "asleep", "woke_up": "awake", "fainted": "unconscious"}        # 意識の状態の遷移(サーバのイベント)
CONSCIOUSNESS = ("awake", "asleep", "unconscious")
# 体制・状態の変化のメッセージ(サーバの state_entered / state_left)。asleep・unconscious は、fell_asleep・fainted がログに出る
STATE_CHANGE_MESSAGES = {("sleep_stance", "entered"): "You get ready to sleep.",
                         ("sleep_stance", "cancelled"): "You stop getting ready to sleep.",
                         ("sleep_stance", "unsafe"): "You cannot stay ready to sleep here."}


def with_consciousness(states, which: str) -> list:
    """状態の名前の一覧の、意識の状態(awake・asleep・unconscious)を、which に差し替える。"""
    return [which] + [n for n in states if n not in CONSCIOUSNESS]
STATE_MESSAGES = {"fell_asleep": "You fell asleep.", "woke_up": "You woke up.", "fainted": "You fainted."}
PRIORITY = ["Player", "Fox", "Rabbit", "Egg", "Wheat", "Grass", "Seed"]


class PanelState:
    """サイドパネル(マップの横の、情報と操作の領域)の状態。page が None なら、閉じている。"""

    def __init__(self):
        self.page: Optional[str] = None     # "help" / "config" / "actions" / None(閉じている)
        self.sub: str = ""                  # ページの中の状態(Config: "menu" / "name" / "tick")
        self.buf: str = ""                  # 入力中の文字列
        self.msg: str = ""                  # パネルに出すメッセージ(成功・エラー)
        self.scroll: int = 0                # 本文の先頭の行(↑↓ でスクロール)
        self.max_scroll: int = 0            # 本文がはみ出している行数(描画のたびに更新。0 ならスクロール不要)


STANDARD_TICK_MS = 50

# 拒否の理由(状態の名前でないもの)の表示文。ないものは、理由の名前をそのまま出す
REASON_TEXT: Dict[str, str] = {"already": "you are already doing that", "not_in_stance": "nothing to cancel"}


def tick_label(ms: Optional[int]) -> str:
    """tick の間隔の表示。0 は最速。例: `50 ms (x1)`・`0 ms (max speed)`・`10 ms (x5)`。"""
    if ms is None:
        return "-"
    if ms == 0:
        return "0 ms (max speed)"
    return f"{ms} ms (x{STANDARD_TICK_MS / ms:.3g})"


class WorldView:
    def __init__(self):
        self.region_size = 32
        self.tick = 0                       # 絶対 tick(世界の開始からのゲーム内の秒数)
        self.game_time: Optional[dict] = None   # サーバが返した、自分の居る Region の惑星の時計
        self.tick_interval_ms: Optional[int] = None   # 現在の 1 tick の実時間(ms)。0 = 最速
        self.my_name = ""                   # 自分の名前(マップ上の表示は、その 1 文字目)
        self.panel = PanelState()           # サイドパネル(Help・Config)の状態。panel.py・pages.py
        self.time_format = "clock"          # "clock"(Day 3 14:05:30)/ "tick"(Tick 259,200)
        self.rows: Dict[Tuple[int, int], List[str]] = {}          # Region -> 地形の行
        self.entities: Dict[str, dict] = {}                       # id -> {species,name,pos,...}
        self.cells: Dict[XY, Dict[str, None]] = {}                # セル -> {entity id}
        self.by_species: Dict[str, Dict[str, None]] = {}
        self.player_id: Optional[str] = None
        self.me_id: Optional[str] = None
        self.alive = True
        self.stats = {"hydration": 0, "energy": 0, "health": 0}
        self.vitals = {"stamina": 100, "wakefulness": 100, "state": ["awake"], "resting": False}   # スタミナ・覚醒度(%)・状態の名前の一覧(導いた状態を含む)
        self.actions: Optional[List[dict]] = None      # GET /players/{id}/actions の一覧(Actions ページ。未取得は None)
        self.actions_stale = True                      # 取り直しが要る(自分の状態が変わった・実行した)
        self.actions_at = 0.0                          # 最後に取得した時刻(time.monotonic)
        self.state_info: Dict[str, dict] = {}     # /config の states(状態・体制の登録表: kind・label・public・cancel_action)
        # PC の知覚の範囲だけを返す view を使うとき: 範囲(自分のセル + 距離 view_r)の地形。None = 全体(snapshot)
        self.view_r: Optional[int] = None
        self.win: Optional[Dict[XY, str]] = None
        self.window_dirty = False                 # 自分が動いた・範囲が変わった → view を取り直す
        self.temps: Dict[Tuple[int, int], float] = {}             # Region -> 気温(℃。snapshot の値)
        self.log: Deque[str] = deque(maxlen=6)

    # --- 初期化 ---
    def load(self, snapshot: dict) -> None:
        self.tick = snapshot["tick"]
        self.region_size = snapshot["region_size"]
        self.rows.clear(); self.entities.clear(); self.cells.clear(); self.by_species.clear()
        for r in snapshot["regions"]:
            self.rows[tuple(r["region"])] = r["terrain"]
            if "temperature_c" in r:
                self.temps[tuple(r["region"])] = r["temperature_c"]
            for e in r["entities"]:
                self._add(e)
        me = self.entities.get(self.me_id) if self.me_id else None
        if me:
            self._set_stats(me)

    def load_view(self, v: dict, region_size: Optional[int] = None) -> None:
        """`GET /players/{id}/view` の結果を取り込む。範囲の外の地形・個体は持たない(サーバが返さない)。"""
        self.tick = v["tick"]
        self.game_time = v.get("game_time", self.game_time)
        if region_size:
            self.region_size = region_size
        self.view_r = v["r"]
        ox, oy = v["origin"]
        self.win = {(ox + i, oy + j): ch for j, row in enumerate(v["rows"]) for i, ch in enumerate(row)}
        self.entities.clear(); self.cells.clear(); self.by_species.clear()
        for e in v["entities"]:
            self._add(e)
        me = v["self"]
        self.player_id, self.me_id, self.alive = me.get("player_id", self.player_id), me["id"], True
        self._add(me)
        self._set_stats(me)
        self.temps[tuple(v["region"])] = v["temperature_c"]
        self.window_dirty = False

    def in_view(self, x: int, y: int) -> bool:
        """知覚の範囲の中か。(snapshot を使うときは、常に True)"""
        if self.view_r is None or self.me_pos is None:
            return True
        return max(abs(x - self.me_pos[0]), abs(y - self.me_pos[1])) <= self.view_r

    def toggle_time_format(self) -> str:
        self.time_format = "tick" if self.time_format == "clock" else "clock"
        return self.time_format

    def time_label(self) -> str:
        """ヘッダの時間表記。時刻表記(その Region の惑星の時計)か、tick 表記(絶対 tick)。"""
        if self.time_format == "tick" or not self.game_time:
            return f"Tick {self.tick:,}"
        return f"{self.game_time['text']} ({self.game_time['planet']})"

    def set_me(self, status: dict) -> None:
        """GET /players/{id} の結果から自分の状態を設定。"""
        self.tick = status.get("tick", self.tick)
        self.game_time = status.get("game_time", self.game_time)
        self.player_id = status["player_id"]
        self.alive = status["alive"]
        self.my_name = status.get("name", self.my_name)
        ent = status.get("entity")
        self.me_id = ent["id"] if ent else None
        if ent:
            self._set_stats(ent)

    def _set_stats(self, e: dict) -> None:
        self.stats = {k: int(e[k]) for k in ("hydration", "energy", "health")}
        wmax = e.get("wakefulness_max") or 0
        self.vitals = {"stamina": int(e.get("stamina", 100)),
                       "wakefulness": int(100 * e["wakefulness"] / wmax) if wmax and e.get("wakefulness") is not None else 100,
                       "state": list(e.get("state", ["awake"])), "resting": bool(e.get("resting", False))}

    def temperature(self) -> Optional[float]:
        """自分の居る Region の気温(snapshot の値)。"""
        if self.me_pos is None:
            return None
        return self.temps.get((self.me_pos[0] // self.region_size, self.me_pos[1] // self.region_size))

    # --- 地形 ---
    def kind(self, x: int, y: int) -> str:
        if self.win is not None:                  # view(知覚の範囲だけ)。範囲の外は空白
            return self.win.get((x, y), " ")
        rows = self.rows.get((x // self.region_size, y // self.region_size))
        if rows is None or x < 0 or y < 0:
            return " "
        return rows[y % self.region_size][x % self.region_size]

    def adjacent_water(self, p: XY) -> bool:
        return any(self.kind(p[0] + dx, p[1] + dy) == "~" for dx, dy in ((0, -1), (0, 1), (-1, 0), (1, 0)))

    def nearest_cell(self, p: XY, kind: str, radius: int) -> Optional[XY]:
        best, bd = None, 10 ** 9
        for y in range(p[1] - radius, p[1] + radius + 1):
            for x in range(p[0] - radius, p[0] + radius + 1):
                if self.kind(x, y) == kind:
                    d = abs(x - p[0]) + abs(y - p[1])
                    if d < bd:
                        best, bd = (x, y), d
        return best

    # --- Entity ---
    @property
    def me(self) -> Optional[dict]:
        return self.entities.get(self.me_id) if self.me_id else None

    @property
    def me_pos(self) -> Optional[XY]:
        m = self.me
        return m["pos"] if m else None

    def at(self, xy: XY) -> List[dict]:
        return [self.entities[i] for i in self.cells.get(xy, ())]

    def of_species(self, species: Iterable[str]) -> List[dict]:
        return [self.entities[i] for s in species for i in self.by_species.get(s, ())]

    def _add(self, e: dict) -> None:
        e = dict(e)
        e["pos"] = tuple(e["pos"])
        self.entities[e["id"]] = e
        self.cells.setdefault(e["pos"], {})[e["id"]] = None
        self.by_species.setdefault(e["species"], {})[e["id"]] = None

    def _remove(self, eid: str) -> Optional[dict]:
        e = self.entities.pop(eid, None)
        if e is None:
            return None
        c = self.cells.get(e["pos"])
        if c is not None:
            c.pop(eid, None)
            if not c:
                del self.cells[e["pos"]]
        self.by_species.get(e["species"], {}).pop(eid, None)
        return e

    def _move(self, eid: str, to: XY) -> None:
        e = self.entities.get(eid)
        if e is None:
            return
        c = self.cells.get(e["pos"])
        if c is not None:
            c.pop(eid, None)
            if not c:
                del self.cells[e["pos"]]
        e["pos"] = to
        self.cells.setdefault(to, {})[eid] = None

    # --- イベント適用 ---
    def apply(self, events: Iterable[dict], tick: Optional[int] = None, game_time: Optional[dict] = None) -> None:
        for ev in events:
            t = ev["type"]
            if ev.get("player_id") == self.player_id or (self.me_id is not None and ev.get("id") == self.me_id):
                self.actions_stale = True             # 自分に関する出来事: 取れる action が変わりうる(Actions ページ)
            if t == "entity_spawned":
                e = ev["entity"]
                self._remove(e["id"])
                self._add(e)
                if e["species"] == "Player" and e.get("player_id") == self.player_id:
                    self.me_id, self.alive = e["id"], True
                    self._set_stats(e)
                    self.log.append("You spawned.")
            elif t == "entity_removed":
                gone = self._remove(ev["id"])
                if ev.get("by") and ev["by"] == self.me_id and gone:
                    self.log.append(f"You ate a {gone['species']}.")
                elif ev["id"] == self.me_id and ev.get("reason") == "death":
                    self.me_id = None
            elif t == "entity_moved":
                if ev["id"] not in self.entities and self.win is not None:       # 知覚の範囲に新しく入ってきた個体
                    self._add({"id": ev["id"], "species": ev.get("species", "?"), "name": ev.get("species", "?"),
                               "pos": ev["to"], "state": ["awake"]})
                self._move(ev["id"], tuple(ev["to"]))
                if ev["id"] == self.me_id:
                    self.window_dirty = True          # 自分が動いた → 範囲(窓)が動いたので、view を取り直す
            elif t == "tick_interval_changed":      # 全員に届く(知覚の範囲に関係なく)
                self.tick_interval_ms = ev["tick_interval_ms"]
                self.log.append(f"{ev.get('name', '?')} changed the tick interval: "
                                f"{ev.get('previous')} -> {tick_label(ev['tick_interval_ms'])}")
            elif t == "player_renamed":
                if ev.get("player_id") == self.player_id:
                    self.my_name = ev["name"]
                e = self.entities.get(ev["id"])
                if e is not None:
                    e["name"] = ev["name"]
            elif t == "stats_changed":
                if ev.get("player_id") == self.player_id:
                    self.stats = {k: ev[k] for k in ("hydration", "energy", "health")}
                    self.vitals = {"stamina": ev.get("stamina", self.vitals["stamina"]),
                                   "wakefulness": ev.get("wakefulness_pct", self.vitals["wakefulness"]),
                                   "state": list(ev.get("state", self.vitals["state"])),
                                   "resting": ev.get("resting", self.vitals["resting"])}
            elif t in STATE_EVENTS:
                e = self.entities.get(ev["id"])
                if e is not None:
                    e["state"] = with_consciousness(e.get("state", ["awake"]), STATE_EVENTS[t])
                    e["resting"] = False
                if ev["id"] == self.me_id:
                    self.vitals["state"] = with_consciousness(self.vitals["state"], STATE_EVENTS[t])
                    self.log.append(STATE_MESSAGES[t])
            elif t in ("state_entered", "state_left"):          # 体制・状態(自分のものだけ届く。他の人には、公開のものだけ)
                if ev["id"] == self.me_id:
                    names = [n for n in self.vitals["state"] if n != ev["state"]]
                    self.vitals["state"] = names + [ev["state"]] if t == "state_entered" else names
                    kind = "entered" if t == "state_entered" else ev.get("reason", "")
                    label = self.state_info.get(ev["state"], {}).get("label", ev["state"])
                    msg = STATE_CHANGE_MESSAGES.get((ev["state"], kind))
                    if msg is None and kind in ("entered", "cancelled", "unsafe"):
                        msg = f"You enter: {label}." if kind == "entered" else f"You leave: {label}."
                    if msg:
                        self.log.append(msg)
            elif t in ("rest_started", "rest_ended"):
                e = self.entities.get(ev["id"])
                if e is not None:
                    e["resting"] = t == "rest_started"
                if ev["id"] == self.me_id:
                    self.vitals["resting"] = t == "rest_started"
                    self.log.append("You are resting." if t == "rest_started" else "You stopped resting.")
            elif t == "player_died":
                if ev.get("player_id") == self.player_id:
                    self.alive = False
                    self.log.append("You died. Press x to respawn.")
            elif t == "command_rejected":
                if ev.get("player_id") == self.player_id:
                    self.log.append(self.rejected_text(ev.get("reason")))
                    if self.panel.page == "actions":      # Actions ページを開いている間は、結果をページにも出す
                        self.panel.msg = self.log[-1]
        if tick is not None:
            self.tick = tick
        if game_time is not None:
            self.game_time = game_time

    def rejected_text(self, reason) -> str:
        """拒否の理由の表示。理由が、止めている状態の名前なら、表示名と、解除のキーの案内(あれば)を添える。"""
        info = self.state_info.get(reason)
        if info is None:
            return f"Rejected: {REASON_TEXT.get(reason, reason)}"
        from .keymap import key_hint
        key = key_hint(info["cancel_action"]) if info.get("cancel_action") else None
        return f"Rejected: blocked by {info.get('label', reason)}" + (f" (press {key} to cancel)" if key else "")

    def census(self) -> Dict[str, int]:
        """個体数(種ごと)。view(知覚の範囲だけ)のときは、範囲の中のものだけ数える。"""
        if self.view_r is None:
            return {s: len(d) for s, d in self.by_species.items() if d}
        out: Dict[str, int] = {}
        for e in self.entities.values():
            if self.in_view(*e["pos"]):
                out[e["species"]] = out.get(e["species"], 0) + 1
        return out
