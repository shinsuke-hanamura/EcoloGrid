// 描画スタイルの形。スタイルは、世界の状態(World)を読んで描くだけで、状態を変えない。
import type { Dir } from "../types";
import type { World } from "../world";

export interface Scene {
  world: World;
  /** 描画の時刻(performance.now() と同じ ms) */
  now: number;
  /** キャンバスの大きさ(CSS px) */
  width: number;
  height: number;
  /** 画面の上・下・右を、HUD やボタンが覆う量(CSS px)。カメラの中心を、残りの領域の中心に置く */
  insetTop?: number;
  insetBottom?: number;
  insetRight?: number;
  /** 拡大の倍率(1 = 知覚の範囲が画面に収まる大きさ。ピンチ・ホイールで変える) */
  zoom?: number;
}

export interface Style {
  readonly id: string;
  readonly label: string;
  /** 動きがなくても、時々描き直す必要があるか(波の揺れなど)。ms の間隔。0 なら不要 */
  readonly idleRedrawMs: number;
  /** 1 フレームを描く */
  draw(ctx: CanvasRenderingContext2D, scene: Scene): void;
  /** 画面の点(CSS px)が指すセル。最後に描いたカメラで計算する */
  cellAt(sx: number, sy: number): readonly [number, number] | null;
  /** 画面の上のスワイプ(dx, dy)を、格子の方向に直す。短すぎれば null */
  dirFromSwipe(dx: number, dy: number): Dir | null;
}
