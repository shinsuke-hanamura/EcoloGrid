// 色の役割(スタイルに共通)。昼と夜の 2 組を持ち、ゲーム内の時刻で混ぜる。
import type { GameTime } from "./types";

export interface Palette {
  paper: string;      // 背景(紙)
  lit: string;        // 知覚の範囲の中の床(明るい紙)
  ink: string;        // 線
  pencil: string;     // 覚えている景色(範囲の外)の線
  grid: string;       // 陸の床の線
  water: string;      // 水面の塗り
  waterLine: string;  // 波・岸の線
  hatch: string;      // 岩の側面の斜線
  accent: string;     // 自分・知覚の範囲
  fox: string;        // キツネの塗り
  plant: string;      // 植物の線
  shadow: string;     // 足元の影
}

export const DAY: Palette = {
  paper: "#efe8da", lit: "#fbf8f1", ink: "#2b2a27", pencil: "#c4bba8", grid: "#d6ccb8", water: "#dfe8ea",
  waterLine: "#6f8f99", hatch: "#8a8478", accent: "#c8553d", fox: "#e7a86f", plant: "#5d7a4a", shadow: "#2b2a27",
};

export const NIGHT: Palette = {
  paper: "#161b29", lit: "#222a3e", ink: "#e9e3d3", pencil: "#46506a", grid: "#3a4560", water: "#24304a",
  waterLine: "#8fb0c4", hatch: "#8d93a6", accent: "#f0a070", fox: "#b9784a", plant: "#9cc48a", shadow: "#000000",
};

function hex(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function mix(a: string, b: string, t: number): string {
  const x = hex(a), y = hex(b);
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * t));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** 見た目の確認用: 時刻に関係なく、昼(0)・夜(1)に固定する(URL の ?time=day・?time=night)。null = 固定しない */
let forced: number | null = null;

export function forceNight(v: number | null): void {
  forced = v;
}

/** 夜の度合い(0 = 昼、1 = 夜)。5〜7 時に明け、18〜20 時に暮れる */
export function nightness(t: GameTime | null): number {
  if (forced != null) return forced;
  if (!t) return 0;
  const h = t.hour + t.minute / 60;
  if (h >= 7 && h < 18) return 0;
  if (h >= 20 || h < 5) return 1;
  return h < 7 ? 1 - (h - 5) / 2 : (h - 18) / 2;
}

export function palette(night: number): Palette {
  if (night <= 0) return DAY;
  if (night >= 1) return NIGHT;
  const out = {} as Palette;
  for (const k of Object.keys(DAY) as (keyof Palette)[]) out[k] = mix(DAY[k], NIGHT[k], night);
  return out;
}
