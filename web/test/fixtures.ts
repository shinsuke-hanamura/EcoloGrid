// テスト用の view・config の雛形
import type { SystemConfig, ViewPayload } from "../src/types";

export function makeView(over: Partial<ViewPayload> = {}): ViewPayload {
  return {
    world_id: "w1", tick: 10, event_seq: 5, center: [5, 5], r: 2, perception_range: 2,
    region: [0, 0], temperature_c: 20, origin: [3, 3],
    rows: [".....", "..~..", ".....", "#....", "....."],
    entities: [{ id: "r1", species: "Rabbit", name: "Rabbit", pos: [6, 5], state: ["awake"] }],
    self: { id: "p1", species: "Player", name: "alice", pos: [5, 5], player_id: "P", state: ["awake"],
      hydration: 80, energy: 70, health: 100, stamina: 90, wakefulness: 50, wakefulness_max: 100 },
    ...over,
  };
}

export const CONFIG: SystemConfig = {
  world_id: "w1",
  world: { region_size: 32, width: 128, height: 128 },
  tick: { tick_interval_ms: 50 },
  limits: { name_max_length: 16 },
  species: { Player: { move_interval_ticks: 5 }, Rabbit: { move_interval_ticks: 4 } },
  states: { sleep_stance: { kind: "stance", label: "Ready to sleep", public: false, cancel_action: "cancel_sleep" } },
};
