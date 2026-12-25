import { describe, expect, it } from "vitest";
import { SWIPE_MIN, classify, clampZoom, dirToward, keyAction, ZOOM_MAX, ZOOM_MIN } from "../src/input";
import { reasonText, sheetEntries } from "../src/controls";

describe("keys", () => {
  it("uses the same keys as the CLI, with arrows as grid directions", () => {
    expect(keyAction("w", false)).toEqual({ kind: "move", dir: "n" });
    expect(keyAction("ArrowRight", false)).toEqual({ kind: "move", dir: "e" });
    expect(keyAction("e", false)).toEqual({ kind: "command", type: "eat" });
    expect(keyAction("r", false)).toEqual({ kind: "command", type: "drink" });
    expect(keyAction("z", false)).toEqual({ kind: "command", type: "rest" });
    expect(keyAction("x", false)).toEqual({ kind: "command", type: "respawn" });
    expect(keyAction("_", false)).toEqual({ kind: "actions" });
    expect(keyAction("q", false)).toBeNull();
  });

  it("reads digits as action numbers only while the Actions sheet is open", () => {
    expect(keyAction("2", true)).toEqual({ kind: "slot", index: 1 });
    expect(keyAction("2", false)).toBeNull();
    expect(keyAction("0", true)).toBeNull();
  });
});

describe("gestures", () => {
  it("tells a tap from a swipe", () => {
    expect(classify(3, 2, 120)).toEqual({ kind: "tap" });
    expect(classify(3, 2, 900)).toBeNull();                       // 長押しはタップにしない
    expect(classify(SWIPE_MIN, 0, 200)).toEqual({ kind: "swipe", dx: SWIPE_MIN, dy: 0 });
    expect(classify(15, 0, 200)).toBeNull();                      // 中途半端な動き
  });

  it("steps toward a tapped cell along the longer axis", () => {
    expect(dirToward([5, 5], [6, 5])).toBe("e");
    expect(dirToward([5, 5], [5, 2])).toBe("n");
    expect(dirToward([5, 5], [1, 7])).toBe("w");
    expect(dirToward([5, 5], [6, 9])).toBe("s");
    expect(dirToward([5, 5], [5, 5])).toBeNull();
  });

  it("keeps the zoom within limits", () => {
    expect(clampZoom(10)).toBe(ZOOM_MAX);
    expect(clampZoom(0.1)).toBe(ZOOM_MIN);
    expect(clampZoom(1.3)).toBe(1.3);
  });
});

describe("reasonText", () => {
  it("explains why an action is unavailable", () => {
    const labels = { sleep_stance: { label: "Ready to sleep" } };
    expect(reasonText("no_water", labels)).toBe("no water next to you");
    expect(reasonText("sleep_stance", labels)).toBe("blocked by Ready to sleep");
    expect(reasonText("strange", labels)).toBe("strange");
    expect(reasonText(null, labels)).toBe("");
  });
});

describe("sheetEntries", () => {
  it("lists only actions without a gesture or button, numbered like the CLI", () => {
    const a = (name: string, args = {}) => ({ name, args, label: name, available: true, reason: null });
    const list = [a("move", { dir: "n" }), a("move", { dir: "s" }), a("eat"), a("drink"), a("rest"), a("wait"),
                  a("sleep"), a("cancel_sleep"), a("dig")];
    expect(sheetEntries(list).map((x) => x.name)).toEqual(["sleep", "cancel_sleep", "wait", "dig"]);
  });
});
