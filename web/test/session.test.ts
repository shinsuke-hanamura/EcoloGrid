import { describe, expect, it } from "vitest";
import { ApiError, type Api, type Credentials } from "../src/api";
import { Session, memoryStore } from "../src/session";
import type { EventsPayload, GameEvent } from "../src/types";
import { CONFIG, makeView } from "./fixtures";

/** 偽のサーバ。必要な振る舞いだけ。 */
class FakeApi implements Api {
  playerId: string | null = null;
  token: string | null = null;
  names = new Set<string>();
  validTokens = new Set<string>();
  worldId = "w1";
  queue: (EventsPayload | ApiError)[] = [];
  calls: string[] = [];
  byPlayer = new Map<string, string>();
  n = 0;

  credentials(): Credentials | null { return this.playerId && this.token ? { playerId: this.playerId, token: this.token } : null; }
  useCredentials(c: Credentials | null) { this.playerId = c?.playerId ?? null; this.token = c?.token ?? null; }
  private auth() { if (!this.token || !this.validTokens.has(this.token)) throw new ApiError(401, "unauthorized"); }

  async health() { return { tick: 1 }; }
  async config() { this.calls.push("config"); return { ...CONFIG, world_id: this.worldId }; }
  async join(name: string) {
    this.calls.push(`join:${name}`);
    if (this.names.has(name)) throw new ApiError(409, { code: "name_taken" });
    this.names.add(name);
    this.n++;
    this.playerId = `P${this.n}`;
    this.token = `T${this.n}`;
    this.validTokens.add(this.token);
    this.byPlayer.set(this.playerId, name);
    return { player_id: this.playerId, token: this.token };
  }
  async status() {
    this.auth();
    return { player_id: this.playerId!, name: this.byPlayer.get(this.playerId!) ?? "?", alive: true, tick: 1, entity: makeView().self };
  }
  async leave() { this.auth(); }
  async command(type: string) { this.auth(); this.calls.push(`cmd:${type}`); return { status: "queued" }; }
  async rename(name: string) { this.auth(); return { name }; }
  async setTickInterval(ms: number) { return { tick_interval_ms: ms, previous: 50 }; }
  async view() { this.auth(); this.calls.push("view"); return makeView({ world_id: this.worldId, event_seq: 5 }); }
  async events(since: number) {
    this.auth();
    this.calls.push(`events:${since}`);
    const next = this.queue.shift();
    if (next instanceof ApiError) throw next;
    return next ?? { world_id: this.worldId, tick: 2, next_seq: since, events: [] };
  }
  async map() { this.auth(); return { origin: [0, 0] as const, rows: ["#"] }; }
  async actions() { this.auth(); return { world_id: this.worldId, tick: 1, state: ["awake"], actions: [] }; }
}

function batch(events: GameEvent[], next_seq: number, world_id = "w1"): EventsPayload {
  return { world_id, tick: 20, next_seq, events };
}

function session(api = new FakeApi(), store = memoryStore()) {
  return { api, store, s: new Session(api, "alice", store, { now: () => 0, sleep: async () => {} }) };
}

describe("Session.start", () => {
  it("joins, saves the token, loads the map and the view", async () => {
    const { api, store, s } = session();
    await s.start();
    expect(store.get()).toEqual({ playerId: "P1", token: "T1" });
    expect(s.nextSeq).toBe(5);
    expect(s.world.meId).toBe("p1");
    expect(s.world.remembered(0, 0)).toBe("#");
    expect(api.calls.filter((c) => c.startsWith("join"))).toEqual(["join:alice"]);
  });

  it("resumes with a saved token instead of joining again (page reload)", async () => {
    const api = new FakeApi();
    const store = memoryStore();
    await new Session(api, "alice", store).start();
    api.calls = [];
    await new Session(api, "alice", store).start();
    expect(api.calls.some((c) => c.startsWith("join"))).toBe(false);
  });

  it("joins again when the saved token is no longer valid", async () => {
    const api = new FakeApi();
    const store = memoryStore();
    store.set({ playerId: "old", token: "stale" });
    await new Session(api, "alice", store).start();
    expect(store.get()).toEqual({ playerId: "P1", token: "T1" });
  });

  it("estimates the real time of one step from the config", async () => {
    const { s } = session();
    await s.start();
    expect(s.stepMs("Player")).toBe(250);
    expect(s.stepMs("Rabbit")).toBe(200);
  });
});

describe("Session.poll", () => {
  it("applies events, advances the sequence, and reloads the view after I move", async () => {
    const { api, s } = session();
    await s.start();
    api.queue.push(batch([{ type: "entity_moved", id: "p1", to: [5, 6] }], 9));
    api.calls = [];
    expect(await s.poll()).toBe(1);
    expect(s.nextSeq).toBe(9);
    expect(api.calls).toEqual(["events:5", "view"]);
  });

  it("resyncs on 410 (events expired)", async () => {
    const { api, s } = session();
    await s.start();
    api.queue.push(new ApiError(410, { code: "events_expired" }));
    api.calls = [];
    expect(await s.poll()).toBe(0);
    expect(api.calls).toContain("view");
  });

  it("resyncs when the world was replaced", async () => {
    const { api, s } = session();
    await s.start();
    api.worldId = "w2";
    api.queue.push(batch([], 1, "w2"));
    await s.poll();
    expect(s.worldId).toBe("w2");
  });

  it("rejoins after the server forgot the player (401), taking another name if needed", async () => {
    const { api, store, s } = session();
    await s.start();
    api.validTokens.clear();                 // サーバの再起動。名前 alice は、まだ他の誰かが使っている
    const infos: string[] = [];
    (s as unknown as { info: (m: string) => void }).info = (m) => infos.push(m);
    await s.poll();
    expect(s.reconnects).toBe(1);
    expect(s.name).toBe("alice2");
    expect(store.get()?.token).toBe("T2");
    expect(infos[0]).toMatch(/Reconnecting/);
  });
});

describe("Session.send", () => {
  it("sends a command and marks the action list stale", async () => {
    const { api, s } = session();
    await s.start();
    s.world.actionsStale = false;
    expect(await s.send("eat")).toBe("queued");
    expect(api.calls).toContain("cmd:eat");
    expect(s.world.actionsStale).toBe(true);
  });

  it("reports busy and dead", async () => {
    const { api, s } = session();
    await s.start();
    api.command = async () => { throw new ApiError(429, "busy"); };
    expect(await s.send("eat")).toBe("busy");
    api.command = async () => { throw new ApiError(409, "dead"); };
    expect(await s.send("eat")).toBe("dead");
    expect(s.world.alive).toBe(false);
  });
});

describe("Session.actionsDue", () => {
  it("refetches when missing, soon after my state changed, and every few seconds", async () => {
    const api = new FakeApi();
    let now = 0;
    const s = new Session(api, "alice", memoryStore(), { now: () => now });
    await s.start();
    expect(s.actionsDue(now)).toBe(true);                     // 未取得
    await s.fetchActions();
    expect(s.actionsDue(now)).toBe(false);
    s.world.actionsStale = true;                               // 自分の状態が変わった
    now = 100;
    expect(s.actionsDue(now)).toBe(false);                     // 間を空ける
    now = 300;
    expect(s.actionsDue(now)).toBe(true);
    await s.fetchActions();
    now = 3299;
    expect(s.actionsDue(now)).toBe(false);
    now = 3300;
    expect(s.actionsDue(now)).toBe(true);                      // 一定の間隔ごと
  });
});
