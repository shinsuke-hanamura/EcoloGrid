// サーバの API が返す形(必要な項目だけ)。正確なスキーマは、サーバの /docs(OpenAPI)。

export type XY = readonly [number, number];
export type Dir = "n" | "s" | "e" | "w";

/** 個体(view の entities・self、イベントの entity)。他の個体は公開の項目だけ。 */
export interface Entity {
  id: string;
  species: string;
  name: string;
  pos: XY;
  state?: string[];
  player_id?: string;
  resting?: boolean;
  // 本人(self)だけが持つ項目
  hydration?: number;
  energy?: number;
  health?: number;
  stamina?: number;
  wakefulness?: number | null;
  wakefulness_max?: number;
}

export interface GameTime {
  planet: string;
  day: number;
  hour: number;
  minute: number;
  second: number;
  text: string;
}

/** GET /players/{id}/view */
export interface ViewPayload {
  world_id: string;
  tick: number;
  event_seq: number;
  center: XY;
  r: number;
  perception_range: number;
  region: XY;
  temperature_c: number;
  origin: XY;
  rows: string[];
  entities: Entity[];
  self: Entity;
  game_time?: GameTime;
}

/** サーバのイベント(type ごとに項目が違うので、緩く持つ)。 */
export interface GameEvent {
  seq?: number;
  tick?: number;
  type: string;
  id?: string;
  player_id?: string;
  [k: string]: unknown;
}

export interface EventsPayload {
  world_id: string;
  tick: number;
  game_time?: GameTime;
  next_seq: number;
  events: GameEvent[];
}

export interface StateInfo {
  kind: string;
  label: string;
  public: boolean;
  derived?: boolean;
  enter_action?: string;
  cancel_action?: string;
}

/** GET /config(使う項目だけ) */
export interface SystemConfig {
  world_id: string;
  world: { region_size: number; width: number; height: number };
  tick: { tick_interval_ms: number };
  limits: { name_max_length: number };
  species: Record<string, { move_interval_ticks?: number }>;
  states: Record<string, StateInfo>;
}

export interface PlayerStatus {
  player_id: string;
  name: string;
  alive: boolean;
  entity: Entity | null;
  tick: number;
  game_time?: GameTime;
}

/** GET /players/{id}/actions の 1 件 */
export interface ActionEntry {
  name: string;
  args: Record<string, unknown>;
  label: string;
  available: boolean;
  reason: string | null;
}

export interface ActionsPayload {
  world_id: string;
  tick: number;
  state: string[];
  actions: ActionEntry[];
}

/** GET /players/{id}/map(知覚した地図。未知のセルは空白) */
export interface MapPayload {
  origin?: XY;
  rows?: string[];
  [k: string]: unknown;
}
