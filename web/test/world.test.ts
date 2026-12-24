import { describe, expect, it } from "vitest";
import { World, withConsciousness, LOG_SIZE } from "../src/world";
import { makeView } from "./fixtures";

function world() {
  const w = new World();
  w.playerId = "P";
  w.stepMs = () => 250;
  w.loadView(makeView(), 32);
  return w;
}

describe("World.loadView", () => {
  it("loads the terrain, the entities and my stats", () => {
    const w = world();
    expect(w.meId).toBe("p1");
    expect(w.mePos).toEqual([5, 5]);
    expect(w.kind(5, 4)).toBe("~");
    expect(w.kind(3, 6)).toBe("#");
    expect(w.kind(0, 0)).toBe(" ");
    expect(w.stats).toEqual({ hydration: 80, energy: 70, health: 100 });
    expect(w.vitals.wakefulness).toBe(50);
    expect(w.census()).toEqual({ Player: 1, Rabbit: 1 });
  });

  it("drops entities that the new view no longer contains, and remembers the terrain it has seen", () => {
    const w = world();
    w.loadView(makeView({ origin: [4, 3], entities: [], self: { ...makeView().self, pos: [6, 5] } }));
    expect(w.entities.has("r1")).toBe(false);
    expect(w.kind(3, 6)).toBe(" ");              // 範囲の外
    expect(w.remembered(3, 6)).toBe("#");        // でも覚えている
  });

  it("knows whether a cell is inside the perception range", () => {
    const w = world();
    expect(w.inView(7, 7)).toBe(true);
    expect(w.inView(8, 5)).toBe(false);
  });

  it("merges the perceived map into remembered terrain", () => {
    const w = world();
    w.loadMap({ origin: [20, 20], rows: ["~ #"] });
    expect(w.remembered(20, 20)).toBe("~");
    expect(w.remembered(21, 20)).toBe(" ");
    expect(w.remembered(22, 20)).toBe("#");
  });
});

describe("World.apply", () => {
  it("moves an entity and interpolates its drawn position", () => {
    const w = world();
    w.apply([{ type: "entity_moved", id: "r1", species: "Rabbit", frm: [6, 5], to: [7, 5] }], 1000);
    const r = w.entities.get("r1")!;
    expect(r.pos).toEqual([7, 5]);
    expect(w.displayPos(r, 1000)).toEqual([6, 5]);
    expect(w.displayPos(r, 1125)).toEqual([6.5, 5]);
    expect(w.displayPos(r, 1250)).toEqual([7, 5]);
    expect(w.animating(1100)).toBe(true);
    expect(w.animating(2000)).toBe(false);
  });

  it("continues from the current drawn position when the next step arrives mid-way", () => {
    const w = world();
    w.apply([{ type: "entity_moved", id: "r1", to: [7, 5] }], 1000);
    w.apply([{ type: "entity_moved", id: "r1", to: [8, 5] }], 1125);
    const r = w.entities.get("r1")!;
    expect(w.displayPos(r, 1125)).toEqual([6.5, 5]);
    expect(w.displayPos(r, 1375)).toEqual([8, 5]);
  });

  it("does not interpolate a jump of more than one cell", () => {
    const w = world();
    w.apply([{ type: "entity_moved", id: "r1", to: [9, 9] }], 1000);
    expect(w.displayPos(w.entities.get("r1")!, 1000)).toEqual([9, 9]);
  });

  it("adds an entity that walks into the range, and marks the window dirty when I move", () => {
    const w = world();
    w.apply([{ type: "entity_moved", id: "f1", species: "Fox", frm: [3, 3], to: [4, 3] }], 0);
    expect(w.entities.get("f1")!.species).toBe("Fox");
    expect(w.windowDirty).toBe(false);
    w.apply([{ type: "entity_moved", id: "p1", to: [5, 6] }], 0);
    expect(w.windowDirty).toBe(true);
  });

  it("reloads the view when an unknown player walks in, to learn its name", () => {
    const w = world();
    w.apply([{ type: "entity_moved", id: "p9", species: "Player", frm: [3, 3], to: [4, 3] }], 0);
    expect(w.windowDirty).toBe(true);
  });

  it("tracks sleep, stats and stance changes, and logs them", () => {
    const w = world();
    w.apply([
      { type: "state_entered", id: "p1", state: "sleep_stance" },
      { type: "fell_asleep", id: "p1" },
      { type: "stats_changed", player_id: "P", hydration: 50, energy: 40, health: 90, stamina: 30, wakefulness_pct: 10, state: ["asleep", "sleep_stance"] },
    ], 0, 99);
    expect(w.tick).toBe(99);
    expect(w.vitals.state).toEqual(["asleep", "sleep_stance"]);
    expect(w.isAsleep(w.me!)).toBe(true);
    expect(w.stats.hydration).toBe(50);
    expect(w.log).toEqual(["You get ready to sleep.", "You fell asleep."]);
  });

  it("explains a rejection, naming the blocking state and how to cancel it", () => {
    const w = world();
    w.stateInfo = { sleep_stance: { kind: "stance", label: "Ready to sleep", public: false, cancel_action: "cancel_sleep" } };
    w.apply([{ type: "command_rejected", player_id: "P", reason: "sleep_stance" },
             { type: "command_rejected", player_id: "P", reason: "no_water" }], 0);
    expect(w.log).toEqual(["Rejected: blocked by Ready to sleep (use Cancel sleep in Actions)",
                           "Rejected: no water next to you"]);
  });

  it("handles eating, death and respawn", () => {
    const w = world();
    w.apply([{ type: "entity_removed", id: "r1", by: "p1" }], 0);
    expect(w.entities.has("r1")).toBe(false);
    w.apply([{ type: "player_died", player_id: "P" }, { type: "entity_removed", id: "p1", reason: "death" }], 0);
    expect(w.alive).toBe(false);
    expect(w.meId).toBeNull();
    w.apply([{ type: "entity_spawned", entity: { id: "p2", species: "Player", name: "alice", pos: [1, 1], player_id: "P" } }], 0);
    expect(w.alive).toBe(true);
    expect(w.meId).toBe("p2");
    expect(w.windowDirty).toBe(true);
    expect(w.log).toEqual(["You ate a Rabbit.", "You died. Tap Respawn.", "You spawned."]);
  });

  it("keeps only the last few log lines and marks actions stale on my events", () => {
    const w = world();
    w.actionsStale = false;
    for (let i = 0; i < LOG_SIZE + 3; i++) w.apply([{ type: "rest_started", id: "p1" }], 0);
    expect(w.log.length).toBe(LOG_SIZE);
    expect(w.actionsStale).toBe(true);
  });
});

describe("withConsciousness", () => {
  it("replaces the consciousness state and keeps the others", () => {
    expect(withConsciousness(["awake", "sleep_stance"], "asleep")).toEqual(["asleep", "sleep_stance"]);
  });
});
