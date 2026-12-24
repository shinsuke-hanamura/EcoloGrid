import { describe, expect, it } from "vitest";
import { DEFAULT_STYLE, STYLES, chooseStyle, registerStyle, saveStyleId, savedStyleId } from "../src/styles/registry";
import type { Style } from "../src/styles/style";

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe("style registry", () => {
  it("starts with line-iso as the default", () => {
    expect(DEFAULT_STYLE).toBe("line-iso");
    expect(chooseStyle(null).id).toBe("line-iso");
    expect(chooseStyle("no-such-style").id).toBe("line-iso");
  });

  it("lets another style be added and chosen, and remembers the choice", async () => {
    const minimal: Style = {
      id: "test-min", label: "Test", idleRedrawMs: 0,
      draw: () => {}, cellAt: () => null, dirFromSwipe: () => null,
    };
    registerStyle({ id: "test-min", label: "Test", load: async () => minimal });
    expect(STYLES.map((s) => s.id)).toContain("test-min");
    const storage = memoryStorage();
    saveStyleId(storage, "test-min");
    const entry = chooseStyle(savedStyleId(storage));
    expect(entry.id).toBe("test-min");
    expect(await entry.load()).toBe(minimal);
  });
});
