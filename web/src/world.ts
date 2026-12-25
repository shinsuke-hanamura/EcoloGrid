// クライアント側の世界の状態(CLI の view.py に相当)。view で初期化し、events を適用して追従する。
// 描画(スタイル)からは、読むだけ。時刻(now: ms)は引数で受け取る(テストで決められるように)。
import type {
  ActionEntry, Entity, GameEvent, GameTime, MapPayload, StateInfo, ViewPayload, XY,
} from "./types";

export const LAND = ".", WATER = "~", ROCK = "#", UNKNOWN = " ";

/** 描画の優先順位(セルに複数いるとき、先頭ほど優先) */
export const PRIORITY = ["Player", "Fox", "Rabbit", "Egg", "Wheat", "Grass", "Seed"];

const CONSCIOUSNESS = ["awake", "asleep", "unconscious"];
const STATE_EVENTS: Record<string, string> = { fell_asleep: "asleep", woke_up: "awake", fainted: "unconscious" };
const STATE_MESSAGES: Record<string, string> = {
  fell_asleep: "You fell asleep.", woke_up: "You woke up.", fainted: "You fainted.",
};
const STATE_CHANGE_MESSAGES: Record<string, string> = {
  "sleep_stance/entered": "You get ready to sleep.",
  "sleep_stance/cancelled": "You stop getting ready to sleep.",
  "sleep_stance/unsafe": "You cannot stay ready to sleep here.",
};
/** 拒否の理由(状態の名前でないもの)の表示文 */
export const REASON_TEXT: Record<string, string> = {
  already: "you are already doing that", not_in_stance: "nothing to cancel",
  no_prey: "nothing to eat here", no_water: "no water next to you", exhausted: "too tired",
  unsafe: "not safe here",
};

export const LOG_SIZE = 6;

export function key(x: number, y: number): string {
  return `${x},${y}`;
}

export function withConsciousness(states: readonly string[], which: string): string[] {
  return [which, ...states.filter((n) => !CONSCIOUSNESS.includes(n))];
}

/** 個体の動き(補間用): from から to へ、start から dur ms で動く。 */
export interface Motion {
  from: XY;
  to: XY;
  start: number;
  dur: number;
}

export interface Stats {
  hydration: number;
  energy: number;
  health: number;
}

export interface Vitals {
  stamina: number;
  wakefulness: number;
  state: string[];
  resting: boolean;
}

export class World {
  tick = 0;
  gameTime: GameTime | null = null;
  tickIntervalMs: number | null = null;
  regionSize = 32;
  playerId: string | null = null;
  meId: string | null = null;
  myName = "";
  alive = true;
  stats: Stats = { hydration: 0, energy: 0, health: 0 };
  vitals: Vitals = { stamina: 100, wakefulness: 100, state: ["awake"], resting: false };
  temperatureC: number | null = null;
  stateInfo: Record<string, StateInfo> = {};
  actions: ActionEntry[] | null = null;
  actionsStale = true;
  log: string[] = [];

  /** 知覚の範囲(中心は自分。チェビシェフ距離 r) */
  viewR: number | null = null;
  /** 範囲の中の地形(view の rows) */
  window = new Map<string, string>();
  /** 覚えている地形(/map と、これまでに見た範囲)。範囲の外を、薄く描くのに使う */
  known = new Map<string, string>();
  /** 自分が動いた → view を取り直す */
  windowDirty = false;

  readonly entities = new Map<string, Entity>();
  readonly motions = new Map<string, Motion>();
  /** 1 歩の実時間(ms)を返す(種ごと)。Session が設定する */
  stepMs: (species: string) => number = () => 250;
  /** 変更の版(描画が、変わったかどうかを知るため) */
  version = 0;

  // --- 初期化 ---
  loadView(v: ViewPayload, regionSize?: number): void {
    this.tick = v.tick;
    this.gameTime = v.game_time ?? this.gameTime;
    if (regionSize) this.regionSize = regionSize;
    this.viewR = v.r;
    this.temperatureC = v.temperature_c;
    const [ox, oy] = v.origin;
    this.window.clear();
    v.rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[i];
        this.window.set(key(ox + i, oy + j), ch);
        if (ch !== UNKNOWN) this.known.set(key(ox + i, oy + j), ch);
      }
    });
    // 範囲の中の個体は、view で置き換える(動いている途中のものは、動きを残す)
    const keep = new Set<string>();
    for (const e of v.entities) { this.add(e); keep.add(e.id); }
    const me = v.self;
    this.playerId = me.player_id ?? this.playerId;
    this.meId = me.id;
    this.alive = true;
    this.add(me);
    keep.add(me.id);
    for (const id of [...this.entities.keys()]) if (!keep.has(id)) this.remove(id);
    this.setStats(me);
    this.windowDirty = false;
    this.version++;
  }

  /** GET /players/{id}/map(知覚した地図)を、覚えている地形に取り込む */
  loadMap(m: MapPayload): void {
    if (!m.rows || !m.origin) return;
    const [ox, oy] = m.origin;
    m.rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] !== UNKNOWN) this.known.set(key(ox + i, oy + j), row[i]);
    });
    this.version++;
  }

  setStatus(s: { player_id: string; alive: boolean; name?: string; tick?: number; game_time?: GameTime; entity: Entity | null }): void {
    this.tick = s.tick ?? this.tick;
    this.gameTime = s.game_time ?? this.gameTime;
    this.playerId = s.player_id;
    this.alive = s.alive;
    this.myName = s.name ?? this.myName;
    this.meId = s.entity ? s.entity.id : null;
    if (s.entity) this.setStats(s.entity);
    this.version++;
  }

  private setStats(e: Entity): void {
    this.stats = { hydration: Math.trunc(e.hydration ?? 0), energy: Math.trunc(e.energy ?? 0), health: Math.trunc(e.health ?? 0) };
    const wmax = e.wakefulness_max ?? 0;
    this.vitals = {
      stamina: Math.trunc(e.stamina ?? 100),
      wakefulness: wmax && e.wakefulness != null ? Math.trunc((100 * e.wakefulness) / wmax) : 100,
      state: [...(e.state ?? ["awake"])],
      resting: Boolean(e.resting),
    };
  }

  // --- 地形・範囲 ---
  get me(): Entity | undefined {
    return this.meId ? this.entities.get(this.meId) : undefined;
  }

  get mePos(): XY | null {
    return this.me?.pos ?? null;
  }

  inView(x: number, y: number): boolean {
    const p = this.mePos;
    if (this.viewR == null || !p) return true;
    return Math.max(Math.abs(x - p[0]), Math.abs(y - p[1])) <= this.viewR;
  }

  /** 範囲の中の地形。範囲の外は UNKNOWN */
  kind(x: number, y: number): string {
    return this.window.get(key(x, y)) ?? UNKNOWN;
  }

  /** 覚えている地形(範囲の外も)。知らないセルは UNKNOWN */
  remembered(x: number, y: number): string {
    return this.known.get(key(x, y)) ?? UNKNOWN;
  }

  /** そのセルの個体(描画の優先順) */
  at(x: number, y: number): Entity[] {
    const out: Entity[] = [];
    for (const e of this.entities.values()) if (e.pos[0] === x && e.pos[1] === y) out.push(e);
    return out.sort((a, b) => rank(a.species) - rank(b.species));
  }

  census(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.entities.values()) {
      if (this.inView(e.pos[0], e.pos[1])) out[e.species] = (out[e.species] ?? 0) + 1;
    }
    return out;
  }

  /** 状態の表示(CLI の state_text と同じ): 意識の状態、休憩、入っている体制の表示名 */
  stateText(): string {
    const st = this.vitals.state;
    if (st.includes("unconscious")) return "Unconscious";
    if (st.includes("asleep")) return "Sleeping";
    const parts = [...(this.vitals.resting ? ["Resting"] : []),
      ...st.filter((n) => this.stateInfo[n]?.kind === "stance").map((n) => this.stateInfo[n]?.label ?? n)];
    return parts.length ? parts.join(", ") : "Awake";
  }

  /** 足元(自分のセル)にいる、自分以外の個体の種 */
  here(): string[] {
    const p = this.mePos;
    if (!p) return [];
    return this.at(p[0], p[1]).filter((e) => e.id !== this.meId).map((e) => e.species);
  }

  /** 時刻の表記: clock = その惑星の時計(Day 3 14:05:30)、tick = 絶対 tick */
  timeLabel(format: "clock" | "tick"): string {
    if (format === "tick" || !this.gameTime) return `Tick ${this.tick.toLocaleString("en-US")}`;
    return this.gameTime.text;
  }

  isAsleep(e: Entity): boolean {
    return (e.state ?? []).includes("asleep") || (e.state ?? []).includes("unconscious");
  }

  // --- 補間 ---
  /** 描画用の位置(動きの途中なら、間の値)。now: performance.now() など */
  displayPos(e: Entity, now: number): readonly [number, number] {
    const m = this.motions.get(e.id);
    if (!m) return e.pos;
    const t = m.dur <= 0 ? 1 : (now - m.start) / m.dur;
    if (t >= 1) return m.to;
    const k = Math.max(0, t);
    return [m.from[0] + (m.to[0] - m.from[0]) * k, m.from[1] + (m.to[1] - m.from[1]) * k];
  }

  /** 動いている途中の個体があるか(描画を続ける必要があるか) */
  animating(now: number): boolean {
    for (const [id, m] of this.motions) {
      if (now - m.start < m.dur) return true;
      this.motions.delete(id);
    }
    return false;
  }

  // --- 個体 ---
  private add(e: Entity): void {
    const prev = this.entities.get(e.id);
    this.entities.set(e.id, { ...prev, ...e, pos: [e.pos[0], e.pos[1]] as const });
  }

  private remove(id: string): Entity | undefined {
    const e = this.entities.get(id);
    this.entities.delete(id);
    this.motions.delete(id);
    return e;
  }

  private move(id: string, to: XY, now: number): void {
    const e = this.entities.get(id);
    if (!e) return;
    const from = e.pos;
    const adjacent = Math.abs(from[0] - to[0]) + Math.abs(from[1] - to[1]) === 1;
    if (adjacent) {
      // 動きの途中で次の歩が来たら、今の表示位置から続ける(飛ばない)
      const cur = this.displayPos(e, now);
      this.motions.set(id, { from: [cur[0], cur[1]], to, start: now, dur: this.stepMs(e.species) });
    } else {
      this.motions.delete(id);           // 離れたセル(復活・越境の補正)は、補間しない
    }
    e.pos = [to[0], to[1]];
  }

  private say(msg: string): void {
    this.log.push(msg);
    if (this.log.length > LOG_SIZE) this.log.splice(0, this.log.length - LOG_SIZE);
  }

  // --- イベント ---
  apply(events: readonly GameEvent[], now: number, tick?: number, gameTime?: GameTime): void {
    for (const ev of events) this.applyOne(ev, now);
    if (tick != null) this.tick = tick;
    if (gameTime) this.gameTime = gameTime;
    this.version++;
  }

  private applyOne(ev: GameEvent, now: number): void {
    const t = ev.type;
    const id = ev.id as string | undefined;
    const isMe = (this.meId != null && id === this.meId) || (ev.player_id != null && ev.player_id === this.playerId);
    if (isMe) this.actionsStale = true;
    switch (t) {
      case "entity_spawned": {
        const e = ev.entity as Entity;
        this.remove(e.id);
        this.add(e);
        if (e.species === "Player" && e.player_id === this.playerId) {
          this.meId = e.id;
          this.alive = true;
          this.setStats(e);
          this.windowDirty = true;
          this.say("You spawned.");
        }
        break;
      }
      case "entity_removed": {
        const gone = this.remove(id!);
        if (ev.by && ev.by === this.meId && gone) this.say(`You ate a ${gone.species}.`);
        else if (id === this.meId && ev.reason === "death") this.meId = null;
        break;
      }
      case "entity_moved": {
        const to = ev.to as XY;
        if (!this.entities.has(id!)) {         // 知覚の範囲に新しく入ってきた個体
          const sp = (ev.species as string) ?? "?";
          const from = (ev.frm as XY | undefined) ?? to;
          this.add({ id: id!, species: sp, name: sp, pos: from, state: ["awake"] });
          // 移動のイベントには名前がない。プレイヤーなら、view を取り直して名札を正しくする
          if (sp === "Player") this.windowDirty = true;
        }
        this.move(id!, to, now);
        if (id === this.meId) this.windowDirty = true;
        break;
      }
      case "tick_interval_changed":
        this.tickIntervalMs = ev.tick_interval_ms as number;
        this.say(`${(ev.name as string) ?? "?"} changed the tick interval to ${String(ev.tick_interval_ms)} ms`);
        break;
      case "player_renamed": {
        if (ev.player_id === this.playerId) this.myName = ev.name as string;
        const e = id ? this.entities.get(id) : undefined;
        if (e) e.name = ev.name as string;
        break;
      }
      case "stats_changed":
        if (ev.player_id === this.playerId) {
          this.stats = { hydration: ev.hydration as number, energy: ev.energy as number, health: ev.health as number };
          this.vitals = {
            stamina: (ev.stamina as number) ?? this.vitals.stamina,
            wakefulness: (ev.wakefulness_pct as number) ?? this.vitals.wakefulness,
            state: [...((ev.state as string[]) ?? this.vitals.state)],
            resting: (ev.resting as boolean) ?? this.vitals.resting,
          };
        }
        break;
      case "fell_asleep": case "woke_up": case "fainted": {
        const which = STATE_EVENTS[t];
        const e = id ? this.entities.get(id) : undefined;
        if (e) { e.state = withConsciousness(e.state ?? ["awake"], which); e.resting = false; }
        if (id === this.meId) {
          this.vitals.state = withConsciousness(this.vitals.state, which);
          this.say(STATE_MESSAGES[t]);
        }
        break;
      }
      case "state_entered": case "state_left":
        if (id === this.meId) {
          const st = ev.state as string;
          const names = this.vitals.state.filter((n) => n !== st);
          this.vitals.state = t === "state_entered" ? [...names, st] : names;
          const kind = t === "state_entered" ? "entered" : ((ev.reason as string) ?? "");
          const label = this.stateInfo[st]?.label ?? st;
          let msg = STATE_CHANGE_MESSAGES[`${st}/${kind}`];
          if (!msg && ["entered", "cancelled", "unsafe"].includes(kind)) {
            msg = kind === "entered" ? `You enter: ${label}.` : `You leave: ${label}.`;
          }
          if (msg) this.say(msg);
        }
        break;
      case "rest_started": case "rest_ended": {
        const e = id ? this.entities.get(id) : undefined;
        if (e) e.resting = t === "rest_started";
        if (id === this.meId) {
          this.vitals.resting = t === "rest_started";
          this.say(t === "rest_started" ? "You are resting." : "You stopped resting.");
        }
        break;
      }
      case "player_died":
        if (ev.player_id === this.playerId) {
          this.alive = false;
          this.say("You died. Tap Respawn.");
        }
        break;
      case "command_rejected":
        if (ev.player_id === this.playerId) this.say(this.rejectedText(ev.reason as string | undefined));
        break;
    }
  }

  /** 拒否の理由の表示。理由が、止めている状態の名前なら、その表示名と、解除の action を添える */
  rejectedText(reason: string | undefined): string {
    const r = reason ?? "?";
    const info = this.stateInfo[r];
    if (!info) return `Rejected: ${REASON_TEXT[r] ?? r}`;
    const cancel = info.cancel_action ? ` (use ${actionTitle(info.cancel_action)} in Actions)` : "";
    return `Rejected: blocked by ${info.label ?? r}${cancel}`;
  }
}

function rank(species: string): number {
  const i = PRIORITY.indexOf(species);
  return i < 0 ? PRIORITY.length : i;
}

function actionTitle(name: string): string {
  return name.split("_").map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}
