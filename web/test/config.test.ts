import { describe, expect, it } from "vitest";
import { apiUrl } from "../src/config";

describe("apiUrl", () => {
  it("joins the API prefix and a path", () => {
    expect(apiUrl("/healthz")).toBe("/api/v1/healthz");
    expect(apiUrl("players")).toBe("/api/v1/players");
  });
});
