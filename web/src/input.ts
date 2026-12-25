// 入力: キー(CLI と同じ割り当て)と、タッチ・マウスの身振り(スワイプ・タップ・押し続けて歩く・ピンチ)。
// 判定の部分は純粋な関数にして、テストする。画面の向き → 格子の方向は、描画スタイルが決める(dirFromSwipe)。
import type { Dir, XY } from "./types";

export type KeyAction =
  | { kind: "move"; dir: Dir }
  | { kind: "command"; type: string }
  | { kind: "actions" }
  | { kind: "settings" }
  | { kind: "time" }
  | { kind: "zoom"; factor: number }
  | { kind: "slot"; index: number };

/** キーの割り当て(CLI の keymap と同じ。wasd と矢印は、どちらも格子の向き: ↑ = 北) */
export const KEYS: Record<string, KeyAction> = {
  w: { kind: "move", dir: "n" }, a: { kind: "move", dir: "w" }, s: { kind: "move", dir: "s" }, d: { kind: "move", dir: "e" },
  arrowup: { kind: "move", dir: "n" }, arrowleft: { kind: "move", dir: "w" },
  arrowdown: { kind: "move", dir: "s" }, arrowright: { kind: "move", dir: "e" },
  e: { kind: "command", type: "eat" }, r: { kind: "command", type: "drink" }, z: { kind: "command", type: "rest" },
  ".": { kind: "command", type: "wait" }, " ": { kind: "command", type: "wait" }, x: { kind: "command", type: "respawn" },
  _: { kind: "actions" }, c: { kind: "settings" }, t: { kind: "time" },
  "+": { kind: "zoom", factor: 1.2 }, "=": { kind: "zoom", factor: 1.2 }, "-": { kind: "zoom", factor: 1 / 1.2 },
};

/** キー → 操作。数字は、Actions のシートを開いている間だけ、その番号の action */
export function keyAction(key: string, sheetOpen: boolean): KeyAction | null {
  if (sheetOpen && /^[1-9]$/.test(key)) return { kind: "slot", index: Number(key) - 1 };
  return KEYS[key.toLowerCase()] ?? null;
}

/** 指を離したときの判定: 少ししか動かず短ければタップ、十分に動けばスワイプ */
export const TAP_MAX_MOVE = 10;
export const TAP_MAX_MS = 450;
export const SWIPE_MIN = 24;

export type Gesture = { kind: "tap" } | { kind: "swipe"; dx: number; dy: number } | null;

export function classify(dx: number, dy: number, ms: number): Gesture {
  const len = Math.hypot(dx, dy);
  if (len <= TAP_MAX_MOVE && ms <= TAP_MAX_MS) return { kind: "tap" };
  if (len >= SWIPE_MIN) return { kind: "swipe", dx, dy };
  return null;
}

/** from から to へ 1 歩進む方向(離れている方の軸を先に)。同じセルなら null */
export function dirToward(from: XY, to: XY): Dir | null {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  if (dx === 0 && dy === 0) return null;
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "e" : "w";
  return dy > 0 ? "s" : "n";
}

export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 2.5;

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

export interface GestureHandlers {
  /** スワイプ(画面の上の向き) */
  swipe(dx: number, dy: number): void;
  /** タップ(画面の点) */
  tap(x: number, y: number): void;
  /** 拡大・縮小(倍率をかける) */
  zoom(factor: number): void;
  /** 押し続けて歩くときの、1 歩の間隔(ms) */
  repeatMs(): number;
}

/**
 * キャンバスの上の身振り。
 * - スワイプ: 1 歩。スワイプのあと指を離さずにいると、同じ向きに歩き続ける
 * - タップ: そのセルの方へ 1 歩
 * - 2 本指: ピンチで拡大・縮小。マウスのホイールでも
 */
export class Gestures {
  private pts = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number }>();
  private swiped = false;
  private repeat: ReturnType<typeof setTimeout> | null = null;
  private pinchDist = 0;

  constructor(private readonly el: HTMLElement, private readonly h: GestureHandlers) {
    el.addEventListener("pointerdown", (e) => this.down(e));
    el.addEventListener("pointermove", (e) => this.move(e));
    el.addEventListener("pointerup", (e) => this.up(e));
    el.addEventListener("pointercancel", (e) => this.cancel(e));
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.h.zoom(Math.exp(-e.deltaY * 0.002));
    }, { passive: false });
  }

  private down(e: PointerEvent): void {
    this.el.setPointerCapture(e.pointerId);
    this.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: e.timeStamp });
    if (this.pts.size === 1) this.swiped = false;
    if (this.pts.size === 2) {
      this.stopRepeat();
      this.pinchDist = this.distance();
    }
  }

  private move(e: PointerEvent): void {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pts.size >= 2) {
      const d = this.distance();
      if (this.pinchDist > 0 && d > 0) this.h.zoom(d / this.pinchDist);
      this.pinchDist = d;
      return;
    }
    if (!this.swiped && Math.hypot(p.x - p.x0, p.y - p.y0) >= SWIPE_MIN) {
      // 指を離す前に、スワイプとして 1 歩。そのまま押していれば歩き続ける
      this.swiped = true;
      const dx = p.x - p.x0, dy = p.y - p.y0;
      this.h.swipe(dx, dy);
      this.startRepeat(dx, dy);
    }
  }

  private up(e: PointerEvent): void {
    const p = this.pts.get(e.pointerId);
    this.pts.delete(e.pointerId);
    this.stopRepeat();
    if (!p || this.pts.size > 0 || this.pinchDist > 0) {
      if (this.pts.size === 0) this.pinchDist = 0;
      return;
    }
    if (this.swiped) return;
    const g = classify(p.x - p.x0, p.y - p.y0, e.timeStamp - p.t0);
    if (g?.kind === "tap") {
      const r = this.el.getBoundingClientRect();
      this.h.tap(p.x - r.left, p.y - r.top);
    }
  }

  private cancel(e: PointerEvent): void {
    this.pts.delete(e.pointerId);
    this.stopRepeat();
    if (this.pts.size === 0) this.pinchDist = 0;
  }

  private distance(): number {
    const [a, b] = [...this.pts.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private startRepeat(dx: number, dy: number): void {
    this.stopRepeat();
    const tick = () => {
      this.h.swipe(dx, dy);
      this.repeat = setTimeout(tick, this.h.repeatMs());
    };
    this.repeat = setTimeout(tick, this.h.repeatMs());
  }

  private stopRepeat(): void {
    if (this.repeat) clearTimeout(this.repeat);
    this.repeat = null;
  }
}
