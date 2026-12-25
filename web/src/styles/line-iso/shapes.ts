// line-iso の個体の線画。幅 64 のセルを基準に描く(u = 倍率)。原点は床のセルの中心、上が −y。
// 素材は画像を持たず、ここで形を定義する(どの解像度でもくっきり)。
import type { Palette } from "../../theme";

export interface Pose {
  /** 右向き(1)・左向き(−1) */
  facing: 1 | -1;
  asleep: boolean;
  /** 自分か(太線・目立つ色) */
  me: boolean;
  /** 歩いている途中の位相(0〜1)。止まっていれば null */
  step: number | null;
}

type Ctx = CanvasRenderingContext2D;

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
}

function line(ctx: Ctx, pts: number[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
  ctx.stroke();
}

export function shadow(ctx: Ctx, p: Palette, rx: number, ry: number): void {
  ctx.save();
  ctx.globalAlpha = 0.13;
  ctx.fillStyle = p.shadow;
  ellipse(ctx, 0, 0, rx, ry);
  ctx.fill();
  ctx.restore();
}

function zzz(ctx: Ctx, p: Palette, x: number, y: number, now: number): void {
  const k = (now / 1400) % 1;
  ctx.save();
  ctx.fillStyle = p.ink;
  ctx.textAlign = "center";
  ctx.globalAlpha = 0.75;
  ctx.font = "italic 600 9px -apple-system, sans-serif";
  ctx.fillText("z", x, y - k * 4);
  ctx.font = "italic 600 7px -apple-system, sans-serif";
  ctx.fillText("z", x + 6, y - 7 - k * 4);
  ctx.restore();
}

function eye(ctx: Ctx, p: Palette, x: number, y: number, closed: boolean): void {
  ctx.fillStyle = p.ink;
  if (closed) {
    line(ctx, [x - 1.6, y, x + 1.6, y]);
  } else {
    ellipse(ctx, x, y, 1.2, 1.2);
    ctx.fill();
  }
}

/** 歩く足の振り(位相から) */
function swing(step: number | null, phase = 0): number {
  return step == null ? 0 : Math.sin((step + phase) * Math.PI * 2) * 2.2;
}

export function rabbit(ctx: Ctx, p: Palette, pose: Pose, now: number): void {
  shadow(ctx, p, 12, 4);
  ctx.save();
  ctx.scale(pose.facing, 1);
  const hop = pose.step == null ? 0 : -Math.abs(Math.sin(pose.step * Math.PI)) * 4;
  ctx.translate(0, hop);
  ctx.fillStyle = p.paper;
  ctx.strokeStyle = p.ink;
  if (pose.asleep) {
    ellipse(ctx, 0, -6, 11, 6); ctx.fill(); ctx.stroke();
    ellipse(ctx, 9, -8, 4.5, 4); ctx.fill(); ctx.stroke();
    ellipse(ctx, 4, -10, 7, 1.8, -0.15); ctx.fill(); ctx.stroke();   // 寝かせた耳
    eye(ctx, p, 11, -8.5, true);
    ctx.restore();
    zzz(ctx, p, 4, -18, now);
    return;
  }
  ellipse(ctx, -10, -9, 2.6, 2.6); ctx.fill(); ctx.stroke();           // 尾
  ellipse(ctx, 0, -9, 10, 7); ctx.fill(); ctx.stroke();                // 体
  ellipse(ctx, 6, -24, 1.8, 6.5, -0.25); ctx.fill(); ctx.stroke();      // 耳(奥)
  ellipse(ctx, 10, -23.5, 1.8, 6.5, 0.15); ctx.fill(); ctx.stroke();    // 耳(手前)
  ellipse(ctx, 8.5, -16, 5, 4.6); ctx.fill(); ctx.stroke();             // 頭
  eye(ctx, p, 10.5, -16.5, false);
  ctx.restore();
}

export function fox(ctx: Ctx, p: Palette, pose: Pose, now: number): void {
  shadow(ctx, p, 15, 4.5);
  ctx.save();
  ctx.scale(pose.facing, 1);
  ctx.strokeStyle = p.ink;
  ctx.fillStyle = p.fox;
  if (pose.asleep) {
    ellipse(ctx, 0, -6, 13, 6.5); ctx.fill(); ctx.stroke();
    ctx.beginPath();                                                     // 体を巻く尾
    ctx.moveTo(-12, -5);
    ctx.quadraticCurveTo(-4, 4, 12, -1);
    ctx.quadraticCurveTo(2, -1, -12, -5);
    ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, -9); ctx.lineTo(15, -7); ctx.lineTo(7, -3); ctx.closePath();
    ctx.fill(); ctx.stroke();
    eye(ctx, p, 10, -6.5, true);
    ctx.restore();
    zzz(ctx, p, 2, -18, now);
    return;
  }
  for (const [x, ph] of [[-8, 0], [-4, 0.5], [5, 0.5], [9, 0]] as const) {   // 脚
    line(ctx, [x, -8, x + swing(pose.step, ph), 0]);
  }
  ctx.beginPath();                                                       // 尾
  ctx.moveTo(-11, -12);
  ctx.quadraticCurveTo(-24, -10, -26, -20);
  ctx.quadraticCurveTo(-18, -16, -11, -16);
  ctx.closePath();
  ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.fillStyle = p.paper;
  ellipse(ctx, -25, -19.5, 2, 1.6, -0.6); ctx.fill();                     // 尾の先(白)
  ctx.restore();
  ellipse(ctx, 0, -13, 12, 6); ctx.fill(); ctx.stroke();                 // 体
  ctx.beginPath();                                                       // 頭
  ctx.moveTo(8, -14); ctx.lineTo(10, -24); ctx.lineTo(13, -20); ctx.lineTo(16, -24);
  ctx.lineTo(17, -18); ctx.lineTo(23, -15); ctx.lineTo(14, -12); ctx.closePath();
  ctx.fill(); ctx.stroke();
  eye(ctx, p, 16, -17, false);
  ctx.restore();
}

export function player(ctx: Ctx, p: Palette, pose: Pose, name: string, now: number): void {
  shadow(ctx, p, 9, 3.2);
  ctx.save();
  const color = pose.me ? p.accent : p.ink;
  ctx.strokeStyle = color;
  ctx.lineWidth = pose.me ? 2.2 : 1.5;
  ctx.fillStyle = p.paper;
  if (pose.asleep) {
    ctx.scale(pose.facing, 1);
    ellipse(ctx, 0, -5, 12, 5); ctx.fill(); ctx.stroke();                 // 横になった体
    ellipse(ctx, 13, -7, 5, 5); ctx.fill(); ctx.stroke();                 // 頭
    eye(ctx, p, 15, -7.5, true);
    ctx.restore();
    zzz(ctx, p, 8, -17, now);
  } else {
    ctx.scale(pose.facing, 1);
    line(ctx, [-3, -11, -3 + swing(pose.step), 0]);                       // 脚
    line(ctx, [3, -11, 3 + swing(pose.step, 0.5), 0]);
    ctx.beginPath();                                                      // 胴
    ctx.moveTo(-6, -11); ctx.lineTo(-5, -24); ctx.lineTo(5, -24); ctx.lineTo(6, -11); ctx.closePath();
    ctx.fill(); ctx.stroke();
    line(ctx, [-5, -22, -8, -14 - swing(pose.step)]);                     // 腕
    line(ctx, [5, -22, 8, -14 + swing(pose.step)]);
    ellipse(ctx, 0, -30, 5.5, 5.5); ctx.fill(); ctx.stroke();             // 頭
    eye(ctx, p, 2.5, -30.5, false);
    ctx.restore();
  }
  if (name) {                                                            // 名札
    ctx.save();
    ctx.font = `${pose.me ? 700 : 500} 9px -apple-system, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillStyle = color;
    ctx.fillText(name, 0, pose.asleep ? -24 : -40);
    ctx.restore();
  }
}

export function grass(ctx: Ctx, p: Palette, seed: number): void {
  ctx.save();
  ctx.strokeStyle = p.plant;
  ctx.lineWidth = 1.2;
  for (let i = -2; i <= 2; i++) {
    const bend = ((seed + i * 7) % 5) - 2;
    const h = 8 + ((seed + i * 3) % 4) * 1.5;
    ctx.beginPath();
    ctx.moveTo(i * 3, 1);
    ctx.quadraticCurveTo(i * 3 + bend * 0.5, -h * 0.6, i * 3 + bend * 1.4, -h);
    ctx.stroke();
  }
  ctx.restore();
}

export function wheat(ctx: Ctx, p: Palette, seed: number): void {
  ctx.save();
  ctx.strokeStyle = p.plant;
  ctx.lineWidth = 1.2;
  for (const dx of [-4, 3]) {
    const lean = ((seed + dx) % 3) - 1;
    line(ctx, [dx, 1, dx + lean * 1.5, -18]);
    ctx.beginPath();
    ctx.moveTo(dx, -6); ctx.quadraticCurveTo(dx + 6, -8, dx + 8, -4);      // 葉
    ctx.stroke();
    ctx.strokeStyle = p.ink;
    ctx.fillStyle = p.paper;
    ellipse(ctx, dx + lean * 1.8, -23, 2.4, 5.2, lean * 0.15);             // 穂
    ctx.fill(); ctx.stroke();
    for (const t of [-1, 1]) line(ctx, [dx + lean * 1.8, -23 + t * 2, dx + lean * 1.8 + 3, -25 + t * 2]);
    ctx.strokeStyle = p.plant;
  }
  ctx.restore();
}

export function seed(ctx: Ctx, p: Palette): void {
  ctx.save();
  ctx.fillStyle = p.ink;
  for (const [x, y] of [[-2, 0], [2, 1], [0, -1.5]]) {
    ellipse(ctx, x, y, 1.6, 1.1);
    ctx.fill();
  }
  ctx.restore();
}

export function egg(ctx: Ctx, p: Palette): void {
  shadow(ctx, p, 5, 1.8);
  ctx.save();
  ctx.fillStyle = p.paper;
  ctx.strokeStyle = p.ink;
  ellipse(ctx, 0, -5.5, 4, 5.5);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

/** 知らない種(将来の追加に備えて): 丸と、種の名前の 1 文字目 */
export function unknown(ctx: Ctx, p: Palette, species: string): void {
  shadow(ctx, p, 7, 2.5);
  ctx.save();
  ctx.fillStyle = p.paper;
  ctx.strokeStyle = p.ink;
  ellipse(ctx, 0, -7, 6, 6);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = p.ink;
  ctx.font = "600 8px -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(species[0] ?? "?", 0, -4);
  ctx.restore();
}
