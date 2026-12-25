import { describe, expect, it } from "vitest";
import { barValues, censusText } from "../src/hud";
import { World } from "../src/world";
import { makeView } from "./fixtures";

function world() {
  const w = new World();
  w.playerId = "P";
  w.stateInfo = { sleep_stance: { kind: "stance", label: "Ready to sleep", public: false } };
  w.loadView(makeView(), 32);
  return w;
}

describe("HUD values", () => {
  it("reads the five bars", () => {
    expect(barValues(world())).toEqual({ hydration: 80, energy: 70, health: 100, stamina: 90, wakefulness: 50 });
  });

  it("counts creatures in view in the CLI's order, leaving out zeros", () => {
    expect(censusText(world())).toBe("Player 1  Rabbit 1");
  });

  it("describes the state like the CLI", () => {
    const w = world();
    expect(w.stateText()).toBe("Awake");
    w.vitals.resting = true;
    w.vitals.state = ["awake", "sleep_stance"];
    expect(w.stateText()).toBe("Resting, Ready to sleep");
    w.vitals.state = ["asleep", "sleep_stance"];
    expect(w.stateText()).toBe("Sleeping");
    w.vitals.state = ["unconscious"];
    expect(w.stateText()).toBe("Unconscious");
  });

  it("lists what is underfoot, and formats the time both ways", () => {
    const w = world();
    expect(w.here()).toEqual([]);
    w.apply([{ type: "entity_moved", id: "r1", to: [5, 5] }], 0);
    expect(w.here()).toEqual(["Rabbit"]);
    w.tick = 259200;
    expect(w.timeLabel("tick")).toBe("Tick 259,200");
    w.gameTime = { planet: "earth", day: 3, hour: 14, minute: 5, second: 30, text: "Day 3 14:05:30" };
    expect(w.timeLabel("clock")).toBe("Day 3 14:05:30");
  });
});
