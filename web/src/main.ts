// Web 版 GUI の入口: 参加 → セッション(世界の状態)→ 描画スタイルで描く。
// 操作は input.ts・controls.ts、表示は hud.ts、設定は settings.ts。
import { ApiClient, ApiError } from "./api";
import { Controls } from "./controls";
import { Hud, type TimeFormat } from "./hud";
import { Gestures, clampZoom, dirToward, keyAction } from "./input";
import { Renderer } from "./renderer";
import { Session, sessionStorageStore } from "./session";
import { Settings } from "./settings";
import { chooseStyle, saveStyleId, savedStyleId } from "./styles/registry";
import { forceNight, nightness, palette } from "./theme";
import type { Dir } from "./types";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $<HTMLDivElement>("app");
const canvas = $<HTMLCanvasElement>("world");
const toastEl = $<HTMLDivElement>("toast");
const joinEl = $<HTMLDivElement>("join");
const form = joinEl.querySelector("form") as HTMLFormElement;
const errEl = joinEl.querySelector(".err") as HTMLDivElement;
const NAME_KEY = "ecologrid.name";
const ZOOM_KEY = "ecologrid.zoom";
const TIME_KEY = "ecologrid.time";

const store = sessionStorageStore(window.sessionStorage);
let session: Session | null = null;
let styleId: string | null = null;
const renderer = new Renderer(canvas, () => session?.world ?? null);
renderer.zoom = clampZoom(Number(localStorage.getItem(ZOOM_KEY)) || 1);

let toastTimer: ReturnType<typeof setTimeout> | null = null;
function toast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add("on");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("on"), 1800);
}

const controls = new Controls(app, { session: () => session, toast });
const hud = new Hud($("hud"), $("log"), () => settings.open(), () => toggleTime());
hud.timeFormat = localStorage.getItem(TIME_KEY) === "tick" ? "tick" : "clock";

function setTimeFormat(f: TimeFormat): void {
  hud.timeFormat = f;
  localStorage.setItem(TIME_KEY, f);
  refreshUi();
}

function toggleTime(): void {
  setTimeFormat(hud.timeFormat === "clock" ? "tick" : "clock");
}

async function useStyle(id: string): Promise<void> {
  const entry = chooseStyle(id);
  renderer.setStyle(await entry.load());
  styleId = entry.id;
  saveStyleId(window.localStorage, entry.id);
}

const settings = new Settings($("settings"), {
  currentStyleId: () => styleId,
  chooseStyle: useStyle,
  timeFormat: () => hud.timeFormat,
  setTimeFormat,
  currentName: () => session?.name ?? "",
  rename: async (name) => { await session?.rename(name); refreshUi(); },
  leave: async () => {
    const s = session;
    session = null;
    await s?.leave();
    askName();
  },
});

/** HUD・ボタンが覆う分を測って、カメラの中心をずらす(縦: 上と下、横: 右) */
function layout(): void {
  const H = window.innerHeight;
  const bar = controls.bar.getBoundingClientRect();
  document.documentElement.style.setProperty("--bar-h", `${Math.round(H - bar.top)}px`);
  const landscape = window.matchMedia("(orientation: landscape) and (min-width: 700px)").matches;
  const h = hud.root.getBoundingClientRect();
  if (landscape) {
    renderer.insetTop = 0;
    renderer.insetBottom = 0;
    renderer.insetRight = window.innerWidth - Math.min(h.left, bar.left) + 6;
  } else {
    const log = hud.logRoot.getBoundingClientRect();
    renderer.insetTop = h.bottom;
    renderer.insetBottom = H - Math.min(bar.top, log.height ? log.top : bar.top);
    renderer.insetRight = 0;
  }
  renderer.invalidate();
}
const ro = new ResizeObserver(layout);
ro.observe(controls.bar);
ro.observe(hud.root);
window.addEventListener("resize", layout);

let lastNight = -1;
function refreshUi(): void {
  const w = session?.world;
  if (!w) return;
  const night = nightness(w.gameTime);
  if (night !== lastNight) {                          // 昼夜で、画面の部品の色も変える
    lastNight = night;
    const p = palette(night);
    const root = document.documentElement.style;
    root.setProperty("--paper", p.paper);
    root.setProperty("--lit", p.lit);
    root.setProperty("--ink", p.ink);
    root.setProperty("--accent", p.accent);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", p.paper);
  }
  hud.update(w);
  controls.update();
}

function step(dir: Dir | null): void {
  if (dir && session) void controls.send("move", { dir }, "Move");
}

function zoomBy(f: number): void {
  renderer.zoom = clampZoom(renderer.zoom * f);
  localStorage.setItem(ZOOM_KEY, String(renderer.zoom));
  renderer.invalidate();
}

new Gestures(canvas, {
  swipe: (dx, dy) => step(renderer.currentStyle?.dirFromSwipe(dx, dy) ?? null),
  tap: (x, y) => {
    const me = session?.world.mePos;
    const cell = renderer.currentStyle?.cellAt(x, y);
    if (me && cell) step(dirToward(me, cell));
  },
  zoom: zoomBy,
  repeatMs: () => session?.stepMs() ?? 250,
});

window.addEventListener("keydown", (ev) => {
  if (!session || !joinEl.hidden || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if ((ev.target as HTMLElement).tagName === "INPUT") return;          // 名前の入力中は、キーを操作にしない
  if (ev.key === "Escape") {
    if (settings.isOpen) settings.close(); else if (controls.sheetOpen) controls.closeSheet();
    return;
  }
  const a = keyAction(ev.key, controls.sheetOpen);
  if (!a) return;
  ev.preventDefault();
  switch (a.kind) {
    case "move": step(a.dir); break;
    case "command": void controls.send(a.type, {}, a.type[0].toUpperCase() + a.type.slice(1)); break;
    case "actions": controls.toggleSheet(); break;
    case "settings": if (settings.isOpen) settings.close(); else settings.open(); break;
    case "time": toggleTime(); break;
    case "zoom": zoomBy(a.factor); break;
    case "slot": controls.sendSlot(a.index); break;
  }
});

async function begin(name: string): Promise<void> {
  const s = new Session(new ApiClient(), name, store, {
    onChange: () => { renderer.invalidate(); refreshUi(); },
    onInfo: (m) => toast(m),
  });
  await s.start();
  session = s;
  if (import.meta.env.DEV) (window as unknown as { eco: unknown }).eco = { session: s, renderer };   // 開発時の確認用
  localStorage.setItem(NAME_KEY, s.name);
  joinEl.hidden = true;
  refreshUi();
  layout();
  void s.run();
}

function askName(message = ""): void {
  joinEl.hidden = false;
  errEl.textContent = message;
  const input = form.elements.namedItem("name") as HTMLInputElement;
  input.value = localStorage.getItem(NAME_KEY) ?? "";
  input.focus();
}

form.addEventListener("submit", (ev) => {
  ev.preventDefault();
  const name = (form.elements.namedItem("name") as HTMLInputElement).value.trim();
  if (!name) return;
  begin(name).catch((e) => {
    askName(e instanceof ApiError && e.code === "name_taken" ? "That name is in use. Try another." : `Cannot join: ${String(e)}`);
  });
});

async function main(): Promise<void> {
  const time = new URLSearchParams(location.search).get("time");
  if (time === "day" || time === "night") forceNight(time === "day" ? 0 : 1);
  await useStyle(savedStyleId(window.localStorage) ?? "");
  if (store.get()) {
    try { await begin(""); return; } catch (e) { console.warn("could not resume the session", e); store.set(null); }
  }
  askName();
}

void main();
