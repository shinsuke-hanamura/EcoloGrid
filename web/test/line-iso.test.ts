import { describe, expect, it } from "vitest";
import { cellAt, dirFromScreen, fitTileW, toCell, toScreen, type Camera } from "../src/styles/line-iso/projection";

const cam: Camera = { cx: 10, cy: 20, tileW: 64, tileH: 32, ox: 200, oy: 300 };

describe("line-iso projection", () => {
  it("puts the camera cell at the screen centre", () => {
    expect(toScreen(cam, 10, 20)).toEqual([200, 300]);
  });

  it("draws north up-left (forward), east up-right, south down-right, west down-left", () => {
    expect(toScreen(cam, 10, 19)).toEqual([168, 284]);   // 北
    expect(toScreen(cam, 11, 20)).toEqual([232, 284]);   // 東
    expect(toScreen(cam, 10, 21)).toEqual([232, 316]);   // 南
    expect(toScreen(cam, 9, 20)).toEqual([168, 316]);    // 西
  });

  it("inverts the projection, and finds the cell under a point", () => {
    const [sx, sy] = toScreen(cam, 13.25, 17.5);
    const [x, y] = toCell(cam, sx, sy);
    expect(x).toBeCloseTo(13.25);
    expect(y).toBeCloseTo(17.5);
    expect(cellAt(cam, ...toScreen(cam, 7, 23))).toEqual([7, 23]);
    expect(cellAt(cam, 200 + 14, 300 + 6)).toEqual([10, 20]);   // 菱形の中なら、中心のセル
  });

  it("turns a screen direction into a grid direction", () => {
    const d = (dx: number, dy: number) => dirFromScreen(dx, dy, 64, 32);
    expect(d(-40, -20)).toBe("n");
    expect(d(40, -20)).toBe("e");
    expect(d(40, 20)).toBe("s");
    expect(d(-40, 20)).toBe("w");
    expect(d(-10, -40)).toBe("n");                                // 上寄りの左上
    expect(d(10, -40)).toBe("e");                                 // 上寄りの右上
    expect(d(3, 2)).toBeNull();                                   // 短すぎるスワイプ
  });

  it("fits the perception range into the screen, within limits", () => {
    expect(fitTileW(1200, 900, 7)).toBe(Math.floor(1200 / 15.5));
    expect(fitTileW(390, 700, 12)).toBe(30);                      // 小さい画面では、下限
    expect(fitTileW(5000, 5000, 2)).toBe(84);                     // 大きい画面では、上限
  });
});
