// Ecologrid WebAPI の薄いクライアント(CLI の api.py に相当)。fetch だけで通信する。
import { API_PREFIX } from "./config";
import type {
  ActionsPayload, EventsPayload, MapPayload, PlayerStatus, SystemConfig, ViewPayload,
} from "./types";

export class ApiError extends Error {
  constructor(readonly status: number, readonly detail: unknown) {
    super(`HTTP ${status}: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }

  /** detail.code(name_taken・world_reset・events_expired など) */
  get code(): string | null {
    const d = this.detail as { code?: unknown } | null;
    return d && typeof d === "object" && typeof d.code === "string" ? d.code : null;
  }
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface Credentials {
  playerId: string;
  token: string;
}

/** Session が使う API の形(テストでは、偽物に差し替える)。 */
export interface Api {
  playerId: string | null;
  credentials(): Credentials | null;
  useCredentials(c: Credentials | null): void;
  health(): Promise<{ tick: number; tick_interval_ms?: number }>;
  config(): Promise<SystemConfig>;
  join(name: string): Promise<{ player_id: string; token: string }>;
  status(): Promise<PlayerStatus>;
  leave(): Promise<void>;
  command(type: string, args?: Record<string, unknown>, commandId?: string): Promise<{ status: string }>;
  rename(name: string): Promise<{ name: string }>;
  setTickInterval(ms: number): Promise<{ tick_interval_ms: number; previous: number }>;
  view(): Promise<ViewPayload>;
  events(since: number, wait?: number, signal?: AbortSignal): Promise<EventsPayload>;
  map(params?: Record<string, number>): Promise<MapPayload>;
  actions(): Promise<ActionsPayload>;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && "randomUUID" in c) return c.randomUUID().replace(/-/g, "");
  return Math.random().toString(16).slice(2) + Date.now().toString(16);
}

export class ApiClient implements Api {
  playerId: string | null = null;
  private token: string | null = null;

  /** base: サーバの場所(同じオリジンなら ""。テストでは "http://server:8000" など) */
  constructor(private readonly base = "", private readonly fetchFn: FetchFn = (i, r) => fetch(i, r)) {}

  credentials(): Credentials | null {
    return this.playerId && this.token ? { playerId: this.playerId, token: this.token } : null;
  }

  useCredentials(c: Credentials | null): void {
    this.playerId = c?.playerId ?? null;
    this.token = c?.token ?? null;
  }

  private async req<T>(method: string, path: string,
    opts: { auth?: boolean; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}): Promise<T> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (opts.auth !== false && this.token) headers["Authorization"] = `Bearer ${this.token}`;
    if (opts.body !== undefined) headers["Content-Type"] = "application/json";
    const r = await this.fetchFn(this.base + API_PREFIX + path, {
      method, headers, signal: opts.signal,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
    const text = await r.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = text; }
    if (!r.ok) {
      const detail = json && typeof json === "object" && "detail" in (json as object) ? (json as { detail: unknown }).detail : json;
      throw new ApiError(r.status, detail);
    }
    return json as T;
  }

  health() { return this.req<{ tick: number; tick_interval_ms?: number }>("GET", "/healthz", { auth: false }); }
  config() { return this.req<SystemConfig>("GET", "/config", { auth: false }); }

  async join(name: string) {
    const j = await this.req<{ player_id: string; token: string }>("POST", "/players", { auth: false, body: { name } });
    this.playerId = j.player_id;
    this.token = j.token;
    return j;
  }

  status() { return this.req<PlayerStatus>("GET", `/players/${this.playerId}`); }

  async leave() {
    await this.req<void>("DELETE", `/players/${this.playerId}`);
    this.token = null;
  }

  command(type: string, args: Record<string, unknown> = {}, commandId = newId()) {
    return this.req<{ status: string }>("POST", `/players/${this.playerId}/commands`,
      { body: { command_id: commandId, type, args } });
  }

  rename(name: string) { return this.req<{ name: string }>("PUT", `/players/${this.playerId}/name`, { body: { name } }); }

  setTickInterval(ms: number) {
    return this.req<{ tick_interval_ms: number; previous: number }>("PUT", "/world/tick-interval", { body: { tick_interval_ms: ms } });
  }

  view() { return this.req<ViewPayload>("GET", `/players/${this.playerId}/view`); }

  events(since: number, wait = 0, signal?: AbortSignal) {
    return this.req<EventsPayload>("GET", `/players/${this.playerId}/events?since=${since}&wait=${wait}`, { signal });
  }

  map(params: Record<string, number> = {}) {
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    return this.req<MapPayload>("GET", `/players/${this.playerId}/map${q ? "?" + q : ""}`);
  }

  actions() { return this.req<ActionsPayload>("GET", `/players/${this.playerId}/actions`); }
}
