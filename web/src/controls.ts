// 画面の上の操作: 下部のボタン(Eat・Drink・Rest・Actions。死亡中は Respawn)と、Actions のシート。
import type { Session } from "./session";
import type { ActionEntry } from "./types";

export interface ControlsHost {
  session(): Session | null;
  /** 送信の結果などを、短く知らせる */
  toast(msg: string): void;
}

const BAR_BUTTONS: { label: string; type?: string; sheet?: true }[] = [
  { label: "Eat", type: "eat" },
  { label: "Drink", type: "drink" },
  { label: "Rest", type: "rest" },
  { label: "Actions", sheet: true },
];

/** スワイプ・タップ・下部のボタンで呼べる action(シートには出さない) */
export const DIRECT_ACTIONS = new Set(["move", "eat", "drink", "rest"]);
/** シートの番号の割り当て(CLI の keymap.ACTION_SLOTS と同じ番号にする) */
export const SLOT_ORDER = ["sleep", "cancel_sleep"];

/** シートに並べる action: 直接呼べないもの。CLI と同じ番号のものを先に、残りはサーバの順 */
export function sheetEntries(actions: readonly ActionEntry[]): ActionEntry[] {
  const rest = actions.filter((a) => !DIRECT_ACTIONS.has(a.name));
  const rank = (a: ActionEntry) => {
    const i = SLOT_ORDER.indexOf(a.name);
    return i < 0 ? SLOT_ORDER.length : i;
  };
  return rest.map((a, i) => [a, i] as const).sort((x, y) => rank(x[0]) - rank(y[0]) || x[1] - y[1]).map((x) => x[0]);
}

/** 拒否・利用不可の理由の表示(world.ts の REASON_TEXT と、状態の表示名) */
export function reasonText(reason: string | null, labels: Record<string, { label?: string }>): string {
  if (!reason) return "";
  const known: Record<string, string> = {
    already: "already doing that", not_in_stance: "nothing to cancel", no_prey: "nothing to eat here",
    no_water: "no water next to you", exhausted: "too tired", unsafe: "not safe here",
  };
  return known[reason] ?? (labels[reason]?.label ? `blocked by ${labels[reason].label}` : reason);
}

export class Controls {
  readonly bar: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly list: HTMLElement;
  private readonly sheetMsg: HTMLElement;
  private readonly respawn: HTMLButtonElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private shownVersion = "";

  constructor(root: HTMLElement, private readonly host: ControlsHost) {
    this.bar = root.querySelector("#bar") as HTMLElement;
    this.sheet = root.querySelector("#sheet") as HTMLElement;
    this.list = this.sheet.querySelector(".list") as HTMLElement;
    this.sheetMsg = this.sheet.querySelector(".msg") as HTMLElement;
    this.respawn = root.querySelector("#respawn") as HTMLButtonElement;

    for (const b of BAR_BUTTONS) {
      const el = document.createElement("button");
      el.textContent = b.label;
      el.addEventListener("click", () => (b.sheet ? this.toggleSheet() : void this.send(b.type!, {}, b.label)));
      this.bar.appendChild(el);
      this.buttons.push(el);
    }
    this.respawn.addEventListener("click", () => void this.send("respawn", {}, "Respawn"));
    this.sheet.querySelector(".close")!.addEventListener("click", () => this.closeSheet());
    this.sheet.addEventListener("click", (e) => { if (e.target === this.sheet) this.closeSheet(); });
  }

  get sheetOpen(): boolean {
    return !this.sheet.hidden;
  }

  /** 世界が変わったら呼ぶ(生死でボタンを切り替え、シートを描き直す) */
  update(): void {
    const s = this.host.session();
    const dead = !!s && !s.world.alive;
    this.respawn.hidden = !dead;
    for (const b of this.buttons) b.disabled = dead;
    if (this.sheetOpen) this.renderSheet();
  }

  async send(type: string, args: Record<string, unknown>, label: string): Promise<void> {
    const s = this.host.session();
    if (!s) return;
    try {
      const r = await s.send(type, args);
      const msg = r === "busy" ? "Too fast; try again." : r === "dead" ? "You are dead. Tap Respawn." : `Sent: ${label}`;
      if (this.sheetOpen) this.sheetMsg.textContent = msg;
      if (r !== "queued" && r !== "duplicate") this.host.toast(msg);
    } catch (e) {
      this.host.toast(`Cannot send: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /** シートの n 番目(0 から)の action を送る(数字キー) */
  sendSlot(i: number): void {
    const all = this.host.session()?.world.actions;
    const a = all ? sheetEntries(all)[i] : undefined;
    if (a) void this.send(a.name, a.args, a.label);
  }

  toggleSheet(): void {
    if (this.sheetOpen) this.closeSheet(); else this.openSheet();
  }

  openSheet(): void {
    this.sheet.hidden = false;
    this.sheetMsg.textContent = "";
    this.shownVersion = "";
    this.renderSheet();
    const tick = () => {
      const s = this.host.session();
      if (!s) return;
      s.refreshActionsIfDue().then((did) => { if (did) this.renderSheet(); }).catch(() => {});
    };
    tick();
    this.refreshTimer = setInterval(tick, 150);
  }

  closeSheet(): void {
    this.sheet.hidden = true;
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }

  private renderSheet(): void {
    const s = this.host.session();
    const w = s?.world;
    const actions = w?.actions;
    // 最新のログ(拒否の理由など)を、シートにも出す
    const last = w?.log[w.log.length - 1] ?? "";
    const key = JSON.stringify([actions, last]);
    if (key === this.shownVersion) return;
    this.shownVersion = key;
    if (last.startsWith("Rejected")) this.sheetMsg.textContent = last;
    this.list.replaceChildren();
    if (!actions) {
      this.list.textContent = "Loading...";
      return;
    }
    sheetEntries(actions).forEach((a: ActionEntry, i) => {
      const row = document.createElement("button");
      row.className = a.available ? "row" : "row off";
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = i < 9 ? String(i + 1) : "";
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = a.label;
      row.append(num, label);
      if (!a.available) {
        const why = document.createElement("span");
        why.className = "why";
        why.textContent = reasonText(a.reason, w!.stateInfo);
        row.append(why);
      }
      // 取れない action も送れる(サーバが理由を付けて拒否する。CLI と同じ)
      row.addEventListener("click", () => void this.send(a.name, a.args, a.label));
      this.list.appendChild(row);
    });
  }
}
