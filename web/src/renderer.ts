// 描画のループ。変化があったとき・動きの途中・スタイルが求める間隔でだけ描く(動きがなければ止まる)。
import type { Scene, Style } from "./styles/style";
import type { World } from "./world";

export class Renderer {
  private style: Style | null = null;
  private ctx: CanvasRenderingContext2D;
  private dirty = true;
  private lastVersion = -1;
  private lastDraw = 0;
  private raf = 0;
  private width = 0;
  private height = 0;
  insetTop = 0;
  insetBottom = 0;
  insetRight = 0;
  zoom = 1;
  /** 描いた回数(確認用) */
  frames = 0;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly world: () => World | null) {
    this.ctx = canvas.getContext("2d")!;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  get currentStyle(): Style | null {
    return this.style;
  }

  setStyle(s: Style): void {
    this.style = s;
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.invalidate();
  }

  private frame(now: number): void {
    this.raf = 0;
    const w = this.world();
    if (!w || !this.style) return;
    const moving = w.animating(now);
    const idle = this.style.idleRedrawMs > 0 && now - this.lastDraw >= this.style.idleRedrawMs;
    if (this.dirty || moving || idle || w.version !== this.lastVersion) {
      const scene: Scene = { world: w, now, width: this.width, height: this.height,
        insetTop: this.insetTop, insetBottom: this.insetBottom, insetRight: this.insetRight, zoom: this.zoom };
      this.style.draw(this.ctx, scene);
      this.frames++;
      this.dirty = false;
      this.lastVersion = w.version;
      this.lastDraw = now;
    }
    // 動きの途中は毎フレーム。止まっていれば、次の変化(invalidate)か、ゆっくりの描き直しまで休む
    if (w.animating(now)) {
      this.raf = requestAnimationFrame((t) => this.frame(t));
    } else if (this.style.idleRedrawMs > 0) {
      setTimeout(() => { if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t)); }, this.style.idleRedrawMs);
    }
  }
}
