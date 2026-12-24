// Session: 参加 → view(知覚の範囲)→ events のロングポーリング、と、切断・リセットからの復帰(CLI の session.py に相当)。
import { ApiError, type Api, type Credentials } from "./api";
import type { SystemConfig } from "./types";
import { World } from "./world";

/** トークンの置き場所(ブラウザでは sessionStorage。テストでは Map) */
export interface CredStore {
  get(): Credentials | null;
  set(c: Credentials | null): void;
}

export function sessionStorageStore(storage: Storage, name = "ecologrid.credentials"): CredStore {
  return {
    get() {
      try { return JSON.parse(storage.getItem(name) ?? "null") as Credentials | null; } catch { return null; }
    },
    set(c) {
      if (c) storage.setItem(name, JSON.stringify(c)); else storage.removeItem(name);
    },
  };
}

export function memoryStore(): CredStore {
  let v: Credentials | null = null;
  return { get: () => v, set: (c) => { v = c; } };
}

export type SendResult = "queued" | "duplicate" | "busy" | "dead";

export interface SessionOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  onInfo?: (msg: string) => void;
  onChange?: () => void;
  pollWaitSec?: number;
}

export class Session {
  world = new World();
  config: SystemConfig | null = null;
  nextSeq = 0;
  worldId: string | null = null;
  reconnects = 0;
  running = false;

  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly info: (msg: string) => void;
  private readonly changed: () => void;
  private readonly pollWaitSec: number;
  private abort: AbortController | null = null;

  constructor(readonly api: Api, public name: string, private readonly store: CredStore, opts: SessionOptions = {}) {
    this.now = opts.now ?? (() => performance.now());
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.info = opts.onInfo ?? (() => {});
    this.changed = opts.onChange ?? (() => {});
    this.pollWaitSec = opts.pollWaitSec ?? 25;
  }

  get tickIntervalMs(): number {
    return this.world.tickIntervalMs ?? this.config?.tick.tick_interval_ms ?? 50;
  }

  /** species が 1 歩進む実時間(ms)= move_interval_ticks × 1 tick の長さ。最速(0 ms)でも下限を設ける */
  stepMs(species = "Player"): number {
    const n = this.config?.species?.[species]?.move_interval_ticks ?? 5;
    return Math.max(60, Math.max(1, n) * this.tickIntervalMs);
  }

  // --- 開始 ---
  /** 設定を取り、参加(保存したトークンがまだ使えれば、それで続ける)して、知覚の範囲を取り込む */
  async start(): Promise<void> {
    this.config = await this.api.config();
    this.worldId = this.config.world_id;
    const saved = this.store.get();
    let resumed = false;
    if (saved) {
      this.api.useCredentials(saved);
      try {
        await this.api.status();
        resumed = true;
      } catch (e) {
        if (!(e instanceof ApiError) || (e.status !== 401 && e.status !== 404 && e.status !== 403)) throw e;
        this.api.useCredentials(null);
        this.store.set(null);
      }
    }
    if (!resumed) {
      await this.api.join(this.name.slice(0, this.config.limits.name_max_length));   // 使用中なら ApiError(409 name_taken)
      this.store.set(this.api.credentials());
    }
    this.newWorld();
    await this.syncState();
  }

  private newWorld(): void {
    const w = new World();
    w.playerId = this.api.playerId;
    w.tickIntervalMs = this.config?.tick.tick_interval_ms ?? null;
    w.stateInfo = this.config?.states ?? {};
    w.stepMs = (sp) => this.stepMs(sp);
    this.world = w;
  }

  private async syncState(): Promise<void> {
    const status = await this.api.status();
    this.world.setStatus(status);
    if (status.name) this.name = status.name;
    try {
      this.world.loadMap(await this.api.map());
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
    }
    try {
      const v = await this.api.view();
      this.world.loadView(v, this.config?.world.region_size);
      this.worldId = v.world_id;
      this.nextSeq = v.event_seq;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;    // 死亡中は view がない
      this.world.alive = false;
    }
    this.changed();
  }

  // --- 復帰 ---
  private async rejoin(): Promise<void> {
    this.reconnects++;
    this.info("Reconnecting (server restarted or timed out)...");
    this.store.set(null);
    this.api.useCredentials(null);
    const max = this.config?.limits.name_max_length ?? 24;
    const base = this.name.slice(0, max);
    try {
      this.name = base;
      await this.start();
      return;
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "name_taken") throw e;
    }
    const stem = base.slice(0, max - 3);
    for (let i = 2; i < 100; i++) {
      this.name = `${stem}${i}`;
      try {
        await this.start();
        this.info(`Name was taken; you are now "${this.name}".`);
        return;
      } catch (e) {
        if (!(e instanceof ApiError) || e.code !== "name_taken") throw e;
      }
    }
    throw new Error("could not rejoin: every name is taken");
  }

  /** 401(サーバの再起動・タイムアウトで退出済み)は、再参加して 1 回だけやり直す */
  private async guard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        await this.rejoin();
        return await fn();
      }
      throw e;
    }
  }

  // --- 進行 ---
  /** events を 1 回取り込む。戻り値は適用したイベントの数。410・世界の入れ替わりは、状態を取り直す */
  async poll(waitSec = 0, signal?: AbortSignal): Promise<number> {
    let j;
    try {
      j = await this.guard(() => this.api.events(this.nextSeq, waitSec, signal));
    } catch (e) {
      if (e instanceof ApiError && e.status === 410) {
        this.info(`Resync (${e.code ?? "gone"})`);
        await this.guard(() => this.syncState());
        return 0;
      }
      throw e;
    }
    if (j.world_id !== this.worldId) {
      await this.guard(() => this.syncState());
      return 0;
    }
    this.world.apply(j.events, this.now(), j.tick, j.game_time);
    this.nextSeq = j.next_seq;
    if (this.world.windowDirty && this.world.alive) await this.reloadView();
    this.changed();
    return j.events.length;
  }

  private async reloadView(): Promise<void> {
    try {
      this.world.loadView(await this.guard(() => this.api.view()), this.config?.world.region_size);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      this.world.alive = false;
    }
  }

  /** ロングポーリングを続ける(stop() まで)。通信の失敗は、間を空けてやり直す */
  async run(): Promise<void> {
    this.running = true;
    let backoff = 500;
    while (this.running) {
      this.abort = new AbortController();
      try {
        await this.poll(this.pollWaitSec, this.abort.signal);
        backoff = 500;
      } catch (e) {
        if (!this.running) break;
        this.info(`Connection problem: ${e instanceof Error ? e.message : String(e)}`);
        await this.sleep(backoff);
        backoff = Math.min(backoff * 2, 8000);
      }
    }
  }

  stop(): void {
    this.running = false;
    this.abort?.abort();
  }

  async leave(): Promise<void> {
    this.stop();
    try { await this.api.leave(); } catch { /* 退出の失敗は無視 */ }
    this.store.set(null);
  }

  // --- 操作 ---
  /** コマンドの送信。戻り値: queued / duplicate / busy(429)/ dead(409) */
  async send(type: string, args: Record<string, unknown> = {}): Promise<SendResult> {
    try {
      const r = await this.guard(() => this.api.command(type, args));
      this.world.actionsStale = true;
      return r.status as SendResult;
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return "busy";
      if (e instanceof ApiError && e.status === 409) {
        this.world.alive = false;
        this.changed();
        return "dead";
      }
      throw e;
    }
  }

  /** Actions のシートを開いている間、取り直す間隔と、状態が変わったときの最短の間隔(ms。CLI と同じ) */
  static readonly ACTIONS_REFRESH_MS = 3000;
  static readonly ACTIONS_MIN_GAP_MS = 300;
  private actionsAt = -Infinity;
  private fetchingActions = false;

  /** 取り直しが要るか: 未取得 / 自分の状態が変わった・実行した(最短の間隔を空けて)/ 一定の間隔ごと */
  actionsDue(now: number): boolean {
    const age = now - this.actionsAt;
    const w = this.world;
    return !this.fetchingActions && (w.actions == null || (w.actionsStale && age >= Session.ACTIONS_MIN_GAP_MS)
      || age >= Session.ACTIONS_REFRESH_MS);
  }

  /** シートを開いている間に呼ぶ。必要なときだけ取り直す。取り直したら true */
  async refreshActionsIfDue(): Promise<boolean> {
    if (!this.actionsDue(this.now())) return false;
    await this.fetchActions();
    return true;
  }

  /** 取れる action の一覧を取り直す。死亡中(409)は空 */
  async fetchActions(): Promise<void> {
    this.actionsAt = this.now();
    this.fetchingActions = true;
    try {
      this.world.actions = (await this.guard(() => this.api.actions())).actions;
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e;
      this.world.actions = [];
      this.world.alive = false;
    } finally {
      this.fetchingActions = false;
    }
    this.world.actionsStale = false;
    this.changed();
  }

  async rename(name: string): Promise<void> {
    const n = name.trim().slice(0, this.config?.limits.name_max_length ?? 24);
    await this.guard(() => this.api.rename(n));
    this.name = this.world.myName = n;
    this.changed();
  }

  /** 状態の突き合わせ(生死・体力・範囲のずれを防ぐ) */
  async refreshStatus(): Promise<void> {
    this.world.setStatus(await this.guard(() => this.api.status()));
    if (this.world.alive) await this.reloadView();
    this.changed();
  }
}
