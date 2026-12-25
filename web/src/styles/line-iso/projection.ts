// line-iso の投影(2:1 の等角)。セル (x, y) の中心 → 画面。格子の北(y−1)は画面の左上、東(x+1)は右上
// (CLI の地図(北が上)を、左に 45° 回した向き。w(前方)= 北 = 左上)。奥ほど y − x が小さい。
import type { Dir } from "../../types";

export interface Camera {
  /** 画面の中心に置くセル(小数可) */
  cx: number;
  cy: number;
  /** セルの菱形の幅・高さ(CSS px)。高さ = 幅 / 2 */
  tileW: number;
  tileH: number;
  /** 画面の中心(CSS px) */
  ox: number;
  oy: number;
}

export function toScreen(c: Camera, x: number, y: number): [number, number] {
  const dx = x - c.cx, dy = y - c.cy;
  return [c.ox + (dx + dy) * (c.tileW / 2), c.oy + (dy - dx) * (c.tileH / 2)];
}

/** 画面の点 → セルの座標(小数) */
export function toCell(c: Camera, sx: number, sy: number): [number, number] {
  const a = (sx - c.ox) / (c.tileW / 2), b = (sy - c.oy) / (c.tileH / 2);
  return [c.cx + (a - b) / 2, c.cy + (a + b) / 2];
}

/** 画面の点が乗っている(床の)セル */
export function cellAt(c: Camera, sx: number, sy: number): [number, number] {
  const [x, y] = toCell(c, sx, sy);
  return [Math.round(x), Math.round(y)];
}

/** 画面の上の向き(dx, dy)→ 格子の方向。画面の左上 = 北、右上 = 東、右下 = 南、左下 = 西 */
export function dirFromScreen(dx: number, dy: number, tileW: number, tileH: number, minLen = 12): Dir | null {
  if (Math.hypot(dx, dy) < minLen) return null;
  const a = dx / (tileW / 2), b = dy / (tileH / 2);
  const gx = (a - b) / 2, gy = (a + b) / 2;
  if (Math.abs(gx) >= Math.abs(gy)) return gx > 0 ? "e" : "w";
  return gy > 0 ? "s" : "n";
}

/** 知覚の範囲(半径 r)が、w × h の画面に収まるセルの幅。小さすぎ・大きすぎにはしない。
 *  一辺 n セルの正方形は、画面で幅 n·tileW、高さ n·tileW/2 の菱形になる */
export function fitTileW(w: number, h: number, r: number, min = 30, max = 84): number {
  const n = 2 * r + 1.5;
  return Math.max(min, Math.min(max, Math.floor(Math.min(w / n, (2 * h) / n))));
}
