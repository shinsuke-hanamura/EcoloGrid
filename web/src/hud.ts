// HUD: 名前・時刻・気温、5 本のバー(Hydration・Energy・Health・Stamina・Wakeful)、状態、範囲内の個体数、足元、ログ。
// CLI の画面の下の行と同じ項目。縦画面では上に、横画面では右の列に置く(配置は CSS)。
import type { World } from "./world";

export const BARS = [
  { key: "hydration", label: "Hydration" },
  { key: "energy", label: "Energy" },
  { key: "health", label: "Health" },
  { key: "stamina", label: "Stamina" },
  { key: "wakefulness", label: "Wakeful" },
] as const;

export type BarKey = (typeof BARS)[number]["key"];

/** バーの値(0〜100) */
export function barValues(w: World): Record<BarKey, number> {
  return { hydration: w.stats.hydration, energy: w.stats.energy, health: w.stats.health,
    stamina: w.vitals.stamina, wakefulness: w.vitals.wakefulness };
}

/** 低いと危ない値(この値未満で、目立つ色にする) */
export const LOW = 25;

/** 範囲内の個体数の表示(CLI と同じ種の順。0 の種は出さない) */
export function censusText(w: World): string {
  const c = w.census();
  const parts = ["Player", "Fox", "Rabbit", "Wheat", "Grass"].filter((k) => c[k]).map((k) => `${k} ${c[k]}`);
  return parts.length ? parts.join("  ") : "-";
}

export type TimeFormat = "clock" | "tick";

export class Hud {
  private readonly head: HTMLElement;
  private readonly bars = new Map<BarKey, { fill: HTMLElement; num: HTMLElement; row: HTMLElement }>();
  private readonly state: HTMLElement;
  private readonly census: HTMLElement;
  private readonly here: HTMLElement;
  private readonly log: HTMLElement;
  timeFormat: TimeFormat = "clock";

  constructor(readonly root: HTMLElement, readonly logRoot: HTMLElement, onSettings: () => void, onTime: () => void) {
    root.innerHTML = `
      <div class="head"><span class="title"></span><button class="gear" aria-label="Settings">⚙</button></div>
      <div class="bars"></div>
      <div class="line"><span class="k">State</span> <span class="state"></span></div>
      <div class="line"><span class="k">In view</span> <span class="census"></span></div>
      <div class="line"><span class="k">Here</span> <span class="here"></span></div>`;
    this.head = root.querySelector(".title") as HTMLElement;
    this.state = root.querySelector(".state") as HTMLElement;
    this.census = root.querySelector(".census") as HTMLElement;
    this.here = root.querySelector(".here") as HTMLElement;
    this.log = logRoot;
    const bars = root.querySelector(".bars") as HTMLElement;
    for (const b of BARS) {
      const row = document.createElement("div");
      row.className = "bar";
      row.innerHTML = `<span class="k">${b.label}</span><span class="track"><span class="fill"></span></span><span class="num"></span>`;
      bars.appendChild(row);
      this.bars.set(b.key, { row, fill: row.querySelector(".fill") as HTMLElement, num: row.querySelector(".num") as HTMLElement });
    }
    (root.querySelector(".gear") as HTMLElement).addEventListener("click", onSettings);
    this.head.addEventListener("click", onTime);          // 時刻を押すと、時計 ⇔ tick の表記を切り替える(CLI の t)
  }

  update(w: World): void {
    const temp = w.temperatureC != null ? `  ·  ${Math.round(w.temperatureC)}°C` : "";
    this.head.textContent = `${w.myName}  ·  ${w.timeLabel(this.timeFormat)}${temp}`;
    const v = barValues(w);
    for (const b of BARS) {
      const el = this.bars.get(b.key)!;
      const n = Math.max(0, Math.min(100, Math.round(v[b.key])));
      el.fill.style.width = `${n}%`;
      el.num.textContent = String(n);
      el.row.classList.toggle("low", n < LOW);
    }
    this.state.textContent = w.alive ? `${w.stateText()}${w.viewR != null ? `  ·  Range ${w.viewR}` : ""}` : "Dead";
    this.census.textContent = censusText(w);
    const here = w.here();
    this.here.textContent = here.length ? here.join(", ") : "-";
    const lines = w.log.slice(-4);
    this.log.replaceChildren(...lines.map((m, i) => {
      const d = document.createElement("div");
      d.textContent = m;
      d.style.opacity = String(0.45 + (0.55 * (i + 1)) / lines.length);
      return d;
    }));
  }
}
