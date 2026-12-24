import { describe, expect, it } from "vitest";
import { DAY, NIGHT, mix, nightness, palette } from "../src/theme";

const at = (hour: number, minute = 0) => ({ planet: "earth", day: 1, hour, minute, second: 0, text: "" });

describe("theme", () => {
  it("is day at noon and night at midnight, with dawn and dusk in between", () => {
    expect(nightness(at(12))).toBe(0);
    expect(nightness(at(0))).toBe(1);
    expect(nightness(at(6))).toBeCloseTo(0.5);
    expect(nightness(at(19))).toBeCloseTo(0.5);
    expect(nightness(null)).toBe(0);
  });

  it("mixes the day and night palettes", () => {
    expect(palette(0)).toBe(DAY);
    expect(palette(1)).toBe(NIGHT);
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(palette(0.5).paper).toBe(mix(DAY.paper, NIGHT.paper, 0.5));
  });
});
