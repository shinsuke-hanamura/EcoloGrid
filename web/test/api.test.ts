import { describe, expect, it } from "vitest";
import { ApiClient, ApiError } from "../src/api";

function fakeFetch(status: number, body: unknown, seen: { url?: string; init?: RequestInit }) {
  return async (url: string, init?: RequestInit) => {
    seen.url = url;
    seen.init = init;
    return new Response(JSON.stringify(body), { status });
  };
}

describe("ApiClient", () => {
  it("keeps the token from join and sends it as a bearer token", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const api = new ApiClient("", fakeFetch(201, { player_id: "P", token: "T" }, seen));
    await api.join("alice");
    expect(seen.url).toBe("/api/v1/players");
    expect(api.credentials()).toEqual({ playerId: "P", token: "T" });
    await api.view().catch(() => {});
    expect(seen.url).toBe("/api/v1/players/P/view");
    expect((seen.init!.headers as Record<string, string>)["Authorization"]).toBe("Bearer T");
  });

  it("raises ApiError with the detail code", async () => {
    const api = new ApiClient("", fakeFetch(409, { detail: { code: "name_taken" } }, {}));
    const e = await api.join("alice").catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(409);
    expect(e.code).toBe("name_taken");
  });

  it("sends a command with a fresh id each time", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const api = new ApiClient("", fakeFetch(202, { status: "queued" }, seen));
    api.useCredentials({ playerId: "P", token: "T" });
    await api.command("move", { dir: "n" });
    const a = JSON.parse(seen.init!.body as string);
    await api.command("move", { dir: "n" });
    const b = JSON.parse(seen.init!.body as string);
    expect(a.type).toBe("move");
    expect(a.args).toEqual({ dir: "n" });
    expect(a.command_id).not.toBe(b.command_id);
  });
});
