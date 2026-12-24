// 描画スタイル line-iso(Line Diorama): フラットな線画・斜め上からの立体。
// 陸 = 菱形の床、水 = 一段低い水面と岸と波、岩 = 高さ 1 の箱(側面に斜線)。範囲の外で覚えている景色は、鉛筆の下書きの線。
import type { Entity } from "../../types";
import { mix, nightness, palette, type Palette } from "../../theme";
import { ROCK, UNKNOWN, WATER, type World } from "../../world";
import type { Scene, Style } from "../style";
import { cellAt, dirFromScreen, fitTileW, toCell, toScreen, type Camera } from "./projection";
import * as shapes from "./shapes";

export function create(): Style {
  return new LineIso();
}

/** 形を描く基準のセルの幅(shapes.ts の座標は、この幅のセルで描いている) */
const DESIGN_W = 64;
/** 個体を、セルに対して大きめに描く倍率 */
const CREATURE_SCALE = 1.5;
const PLANTS = new Set(["Grass", "Wheat", "Seed"]);
const PLANT_SLOTS: readonly (readonly [number, number])[] = [[0, 0], [-12, -4], [12, -4], [0, -8], [-12, 4], [12, 4]];
const ANIMAL_SLOTS: readonly (readonly [number, number])[] = [[0, 2], [-11, -3], [11, -3], [0, -7]];

interface Cell {
  x: number;
  y: number;
  ch: string;
  /** 範囲の外(覚えている景色) */
  soft: boolean;
}

interface Sprite {
  depth: number;
  draw: () => void;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

class LineIso implements Style {
  readonly id = "line-iso";
  readonly label = "Line Diorama";
  readonly idleRedrawMs = 500;          // 波の揺れ(動きがなくても、ゆっくり描き直す)
  private cam: Camera | null = null;
  private facing = new Map<string, 1 | -1>();

  cellAt(sx: number, sy: number): readonly [number, number] | null {
    return this.cam ? cellAt(this.cam, sx, sy) : null;
  }

  dirFromSwipe(dx: number, dy: number) {
    const w = this.cam?.tileW ?? DESIGN_W;
    return dirFromScreen(dx, dy, w, w / 2);
  }

  draw(ctx: CanvasRenderingContext2D, scene: Scene): void {
    const { world: w, now, width, height } = scene;
    const p = palette(nightness(w.gameTime));
    const top = scene.insetTop ?? 0;
    const availW = width - (scene.insetRight ?? 0), availH = height - top - (scene.insetBottom ?? 0);
    const me = w.me;
    const center = me ? w.displayPos(me, now) : this.cam ? [this.cam.cx, this.cam.cy] as const : [0, 0] as const;
    const tileW = Math.round(Math.min(200, Math.max(16, fitTileW(availW, availH, w.viewR ?? 7) * (scene.zoom ?? 1))));
    const cam: Camera = { cx: center[0], cy: center[1], tileW, tileH: tileW / 2, ox: availW / 2, oy: top + availH / 2 + tileW * 0.15 };
    this.cam = cam;

    ctx.fillStyle = p.paper;
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    const cells = this.visibleCells(w, cam, width, height);
    const sprites: Sprite[] = [];
    this.drawFloors(ctx, p, cam, cells, w, now);
    for (const c of cells) {
      if (c.ch === ROCK) sprites.push({ depth: c.y - c.x, draw: () => this.rock(ctx, p, cam, w, c) });
    }
    this.entitySprites(ctx, p, cam, w, now, sprites);
    this.drawRange(ctx, p, cam, w);
    sprites.sort((a, b) => a.depth - b.depth);
    for (const s of sprites) s.draw();

    if (me && w.isAsleep(me)) {                     // 眠っている間は、画面を薄く暗くする
      ctx.fillStyle = "rgba(14, 18, 32, 0.28)";
      ctx.fillRect(0, 0, width, height);
    }
  }

  // --- 地形 ---
  private terrain(w: World, x: number, y: number): Cell | null {
    if (w.inView(x, y)) {
      const ch = w.kind(x, y);
      if (ch !== UNKNOWN) return { x, y, ch, soft: false };
    }
    const ch = w.remembered(x, y);
    return ch === UNKNOWN ? null : { x, y, ch, soft: true };
  }

  private visibleCells(w: World, cam: Camera, width: number, height: number): Cell[] {
    // 画面の四隅が指すセルの範囲(+ 余白)を、奥から手前へ
    const pts = [[0, 0], [width, 0], [0, height], [width, height]].map(([sx, sy]) => toCell(cam, sx, sy));
    const x0 = Math.floor(Math.min(...pts.map((q) => q[0]))) - 1, x1 = Math.ceil(Math.max(...pts.map((q) => q[0]))) + 1;
    const y0 = Math.floor(Math.min(...pts.map((q) => q[1]))) - 1, y1 = Math.ceil(Math.max(...pts.map((q) => q[1]))) + 2;
    const out: Cell[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const c = this.terrain(w, x, y);
        if (c) out.push(c);
      }
    }
    return out.sort((a, b) => (a.y - a.x) - (b.y - b.x));
  }

  private diamond(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, lift = 0): void {
    const [t, r, b, l] = this.corners(cam, x, y);
    ctx.moveTo(t[0], t[1] - lift);
    ctx.lineTo(r[0], r[1] - lift);
    ctx.lineTo(b[0], b[1] - lift);
    ctx.lineTo(l[0], l[1] - lift);
    ctx.closePath();
  }

  /** 菱形の 4 隅(上・右・下・左)。辺: 左上 = 北の隣、右上 = 東、右下 = 南、左下 = 西 */
  private corners(cam: Camera, x: number, y: number) {
    return [toScreen(cam, x + 0.5, y - 0.5), toScreen(cam, x + 0.5, y + 0.5),
            toScreen(cam, x - 0.5, y + 0.5), toScreen(cam, x - 0.5, y - 0.5)] as const;
  }

  private drawFloors(ctx: CanvasRenderingContext2D, p: Palette, cam: Camera, cells: Cell[], w: World, now: number): void {
    // 範囲の中の床は、明るい紙で塗る(見えている所が、ひと目でわかる)
    ctx.beginPath();
    for (const c of cells) if (!c.soft) this.diamond(ctx, cam, c.x, c.y);
    ctx.fillStyle = p.lit;
    ctx.fill();

    // 陸の床の線: 範囲の中は細い線、範囲の外(覚えている景色)は、鉛筆の点線
    for (const soft of [true, false]) {
      ctx.beginPath();
      for (const c of cells) if (c.soft === soft && c.ch !== WATER) this.diamond(ctx, cam, c.x, c.y);
      ctx.strokeStyle = soft ? p.pencil : p.grid;
      ctx.lineWidth = 1;
      ctx.setLineDash(soft ? [2, 3] : []);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const d = cam.tileH * 0.22;                  // 水面の低さ
    for (const c of cells) {
      if (c.ch !== WATER) continue;
      const [t, r, , l] = this.corners(cam, c.x, c.y);
      // 水面(格子に揃えて塗る。低さは、奥の岸の帯で見せる)
      ctx.beginPath();
      this.diamond(ctx, cam, c.x, c.y);
      ctx.fillStyle = c.soft ? mix(p.paper, p.water, 0.5) : p.water;
      ctx.fill();
      // 岸: 奥の 2 辺(北・東の隣が水でなければ)に、水面まで下がる壁
      const bank = (nx: number, ny: number, a: readonly [number, number], z: readonly [number, number]) => {
        const n = this.terrain(w, nx, ny);
        if (n && n.ch === WATER) return;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]); ctx.lineTo(z[0], z[1] + d); ctx.lineTo(a[0], a[1] + d); ctx.closePath();
        ctx.fillStyle = c.soft ? p.paper : mix(p.lit, p.water, 0.45);
        ctx.fill();
        ctx.strokeStyle = c.soft ? p.pencil : p.waterLine;
        ctx.lineWidth = 1;
        ctx.setLineDash(c.soft ? [2, 3] : []);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]);
        ctx.moveTo(a[0], a[1] + d); ctx.lineTo(z[0], z[1] + d);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      bank(c.x, c.y - 1, l, t);
      bank(c.x + 1, c.y, t, r);
      // 波(範囲の中だけ、ゆっくり揺れる)
      if (!c.soft) {
        const [cx, cy] = toScreen(cam, c.x, c.y);
        const ph = now / 900 + c.x * 0.9 + c.y * 1.7;
        ctx.strokeStyle = p.waterLine;
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.6;
        const shift = (((c.x * 7 + c.y * 13) % 5) - 2) * cam.tileW * 0.05;      // セルごとに、波の位置をずらす
        for (const [ox, oy] of [[shift, d + cam.tileH * 0.02]]) {
          const len = cam.tileW * 0.3, amp = cam.tileH * 0.045;
          ctx.beginPath();
          for (let i = 0; i <= 8; i++) {
            const k = i / 8;
            const x = cx + ox - len / 2 + len * k;
            const y = cy + oy + Math.sin(k * Math.PI * 2 + ph) * amp;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    }
  }

  /** 岩(高さ 1 の箱)。隣も岩なら、間の辺と側面を描かず、ひとかたまりに見せる */
  private rock(ctx: CanvasRenderingContext2D, p: Palette, cam: Camera, w: World, c: Cell): void {
    const h = cam.tileH * 0.95;
    const [t, r, b, l] = this.corners(cam, c.x, c.y);
    const up = (q: readonly [number, number]) => [q[0], q[1] - h] as const;
    const rockAt = (x: number, y: number) => this.terrain(w, x, y)?.ch === ROCK;
    // 見える側面: 左下の面 = 西の隣との境、右下の面 = 南の隣との境
    const westRock = rockAt(c.x - 1, c.y), southRock = rockAt(c.x, c.y + 1);
    const ink = c.soft ? p.pencil : p.ink;
    ctx.setLineDash(c.soft ? [2, 3] : []);
    const face = (pts: readonly (readonly [number, number])[], fill: string, gap: number) => {
      ctx.beginPath();
      pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1])));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (gap && !c.soft) this.hatch(ctx, p, pts, gap);
    };
    if (!westRock) face([l, b, up(b), up(l)], c.soft ? p.paper : mix(p.lit, p.ink, 0.04), 5);   // 左の側面(明るい方)
    if (!southRock) face([b, r, up(r), up(b)], c.soft ? p.paper : mix(p.lit, p.ink, 0.09), 3);     // 右の側面(暗い方)
    face([up(t), up(r), up(b), up(l)], c.soft ? p.paper : p.lit, 0);                          // 上面
    // 輪郭: 上面の外側の辺と、見えている側面の縦の辺
    ctx.beginPath();
    const edge = (a: readonly [number, number], z: readonly [number, number]) => { ctx.moveTo(a[0], a[1]); ctx.lineTo(z[0], z[1]); };
    if (!rockAt(c.x, c.y - 1)) edge(up(l), up(t));
    if (!rockAt(c.x + 1, c.y)) edge(up(t), up(r));
    if (!southRock) { edge(up(r), up(b)); edge(b, r); edge(r, up(r)); }
    if (!westRock) { edge(up(b), up(l)); edge(l, b); edge(l, up(l)); }
    if (!westRock || !southRock) edge(b, up(b));
    ctx.strokeStyle = ink;
    ctx.lineWidth = c.soft ? 1 : 1.3;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** 多角形の中に、斜線を引く(gap: 線の間隔 px) */
  private hatch(ctx: CanvasRenderingContext2D, p: Palette, pts: readonly (readonly [number, number])[], gap: number): void {
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    for (let x = x0 - (y1 - y0); x < x1; x += gap) {
      ctx.moveTo(x, y1);
      ctx.lineTo(x + (y1 - y0), y0);
    }
    ctx.strokeStyle = p.hatch;
    ctx.lineWidth = 0.7;
    ctx.globalAlpha = 0.45;
    ctx.stroke();
    ctx.restore();
  }

  // --- 知覚の範囲 ---
  private drawRange(ctx: CanvasRenderingContext2D, p: Palette, cam: Camera, w: World): void {
    const m = w.mePos, r = w.viewR;
    if (!m || r == null) return;
    const pts = [toScreen(cam, m[0] - r - 0.5, m[1] - r - 0.5), toScreen(cam, m[0] + r + 0.5, m[1] - r - 0.5),
                 toScreen(cam, m[0] + r + 0.5, m[1] + r + 0.5), toScreen(cam, m[0] - r - 0.5, m[1] + r + 0.5)];
    ctx.beginPath();
    pts.forEach((q, i) => (i === 0 ? ctx.moveTo(q[0], q[1]) : ctx.lineTo(q[0], q[1])));
    ctx.closePath();
    ctx.strokeStyle = p.accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([6, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  // --- 個体 ---
  private entitySprites(ctx: CanvasRenderingContext2D, p: Palette, cam: Camera, w: World, now: number, out: Sprite[]): void {
    const u = (cam.tileW / DESIGN_W) * CREATURE_SCALE;
    const slots = new Map<string, { plants: number; animals: number }>();
    const list = [...w.entities.values()].sort((a, b) => a.id.localeCompare(b.id));
    for (const e of list) {
      // 範囲の外へ出た個体は、その後の動きが届かない(最後に見た場所に残る)ので描かない(CLI と同じ)
      if (!w.inView(e.pos[0], e.pos[1])) continue;
      const k = `${e.pos[0]},${e.pos[1]}`;
      const s = slots.get(k) ?? { plants: 0, animals: 0 };
      slots.set(k, s);
      const plant = PLANTS.has(e.species) || e.species === "Egg";
      const slot = plant ? PLANT_SLOTS[s.plants++ % PLANT_SLOTS.length] : ANIMAL_SLOTS[s.animals++ % ANIMAL_SLOTS.length];
      const pos = w.displayPos(e, now);
      const [sx, sy] = toScreen(cam, pos[0], pos[1]);
      const ox = (slot[0] * u) / CREATURE_SCALE, oy = (slot[1] * u * 0.5) / CREATURE_SCALE;
      const depth = pos[1] - pos[0] + (plant ? -0.01 : 0.01);
      out.push({ depth, draw: () => {
        ctx.save();
        ctx.translate(sx + ox, sy + oy);
        ctx.scale(u, u);
        ctx.lineWidth = Math.max(1.4, 0.9 / u);
        this.entity(ctx, p, w, e, now, u);
        ctx.restore();
      } });
    }
  }

  private entity(ctx: CanvasRenderingContext2D, p: Palette, w: World, e: Entity, now: number, u: number): void {
    const m = w.motions.get(e.id);
    const moving = m && now - m.start < m.dur;
    if (m) {
      const dx = (m.to[0] - m.from[0]) + (m.to[1] - m.from[1]);       // 画面の横の向き
      if (Math.abs(dx) > 0.01) this.facing.set(e.id, dx > 0 ? 1 : -1);
    }
    const pose: shapes.Pose = {
      facing: this.facing.get(e.id) ?? (hash(e.id) % 2 ? 1 : -1),
      asleep: w.isAsleep(e),
      me: e.id === w.meId,
      step: moving ? (now - m!.start) / m!.dur : null,
    };
    switch (e.species) {
      case "Rabbit": shapes.rabbit(ctx, p, pose, now); break;
      case "Fox": shapes.fox(ctx, p, pose, now); break;
      case "Player":
        if (pose.me) {                                   // 自分の足元の印
          ctx.save();
          ctx.strokeStyle = p.accent;
          ctx.globalAlpha = 0.7;
          ctx.lineWidth = Math.max(1.2, 0.9 / u);
          ctx.beginPath();
          ctx.ellipse(0, 0, 16, 7, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        shapes.player(ctx, p, pose, e.name ?? "", now);
        break;
      case "Grass": shapes.grass(ctx, p, hash(e.id)); break;
      case "Wheat": shapes.wheat(ctx, p, hash(e.id)); break;
      case "Seed": shapes.seed(ctx, p); break;
      case "Egg": shapes.egg(ctx, p); break;
      default: shapes.unknown(ctx, p, e.species);
    }
  }
}

