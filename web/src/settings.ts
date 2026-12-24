// 設定のシート: 描画スタイル、時刻の表記、名前の変更、退出。
import { ApiError } from "./api";
import type { TimeFormat } from "./hud";
import { STYLES } from "./styles/registry";

export interface SettingsHost {
  currentStyleId(): string | null;
  chooseStyle(id: string): Promise<void>;
  timeFormat(): TimeFormat;
  setTimeFormat(f: TimeFormat): void;
  currentName(): string;
  rename(name: string): Promise<void>;
  leave(): Promise<void>;
}

export class Settings {
  private readonly msg: HTMLElement;

  constructor(private readonly root: HTMLElement, private readonly host: SettingsHost) {
    root.innerHTML = `
      <div class="panel">
        <header><h2>Settings</h2><button class="close">Close</button></header>
        <div class="msg"></div>
        <div class="group"><div class="k">Style</div><div class="styles choices"></div></div>
        <div class="group"><div class="k">Time</div><div class="times choices"></div></div>
        <form class="group name"><div class="k">Name</div>
          <div class="inline"><input name="name" maxlength="24" autocomplete="off" autocapitalize="off" /><button>Change</button></div></form>
        <div class="group"><button class="leave">Leave the world</button></div>
      </div>`;
    this.msg = root.querySelector(".msg") as HTMLElement;
    root.querySelector(".close")!.addEventListener("click", () => this.close());
    root.addEventListener("click", (e) => { if (e.target === root) this.close(); });
    const form = root.querySelector("form.name") as HTMLFormElement;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = form.elements.namedItem("name") as HTMLInputElement;
      this.host.rename(input.value).then(() => { this.msg.textContent = `Name changed: ${input.value.trim()}`; }).catch((err) => {
        this.msg.textContent = err instanceof ApiError && err.code === "name_taken" ? "That name is in use." : `Cannot change: ${String(err)}`;
      });
    });
    root.querySelector(".leave")!.addEventListener("click", () => {
      this.close();
      void this.host.leave();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(): void {
    this.root.hidden = false;
    this.msg.textContent = "";
    (this.root.querySelector("form.name input") as HTMLInputElement).value = this.host.currentName();
    this.render();
  }

  close(): void {
    this.root.hidden = true;
  }

  private render(): void {
    const styles = this.root.querySelector(".styles") as HTMLElement;
    styles.replaceChildren(...STYLES.map((s) => this.choice(s.label, s.id === this.host.currentStyleId(), async () => {
      await this.host.chooseStyle(s.id);
      this.render();
    })));
    const times = this.root.querySelector(".times") as HTMLElement;
    times.replaceChildren(...(["clock", "tick"] as const).map((f) => this.choice(f === "clock" ? "Clock" : "Tick",
      f === this.host.timeFormat(), async () => { this.host.setTimeFormat(f); this.render(); })));
  }

  private choice(label: string, on: boolean, pick: () => Promise<void>): HTMLButtonElement {
    const b = document.createElement("button");
    b.type = "button";
    b.className = on ? "choice on" : "choice";
    b.textContent = label;
    b.addEventListener("click", () => void pick());
    return b;
  }
}
