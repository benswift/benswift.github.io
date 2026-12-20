import { describe, expect, it } from "vitest";
import {
  gridRows,
  lampTransmittance,
  TEXT_IMAGE_LEVELS,
  textImageRows,
  toneLevels,
} from "./text-image";

describe("gridRows", () => {
  it("keeps the source's proportions with cells 0.6 as wide as they are tall", () => {
    expect(gridRows(100, 1000, 1000)).toBe(60);
    expect(gridRows(100, 1000, 500)).toBe(30);
  });
});

describe("toneLevels", () => {
  it("preserves the chosen ink levels despite large areas of paper", () => {
    const pixels = [255, 255, 255, 255, 177, 98, 20];
    expect(toneLevels(pixels, { palette: [0, 4, 6, 7] })).toEqual([0, 0, 0, 0, 4, 6, 7]);
  });

  it("makes black full ink and white paper", () => {
    const levels = toneLevels([0, 255]);
    expect(levels[0]).toBe(TEXT_IMAGE_LEVELS - 1);
    expect(levels[1]).toBe(0);
  });

  it("swaps ink and paper when inverted", () => {
    expect(toneLevels([0, 255], { invert: true })).toEqual([0, TEXT_IMAGE_LEVELS - 1]);
  });

  it("spreads a low-contrast image across the whole ramp", () => {
    const grey = Array.from({ length: 800 }, (_, i) => 100 + (i % 8));
    const levels = new Set(toneLevels(grey));
    expect(levels.size).toBe(TEXT_IMAGE_LEVELS);
  });
});

describe("textImageRows", () => {
  it("keeps full-width characters in one cell each", () => {
    const [row] = textImageRows([4, 4], 2, "威海");
    expect(row).toContain('<span class="ti-wide">威</span><span class="ti-wide">海</span>');
  });

  it("lays the stream out in reading order, one span per run of a level", () => {
    expect(textImageRows([7, 7, 0, 3, 3, 3], 3, "abcd")).toEqual([
      '<span class="ti-7">ab</span><span class="ti-0">c</span>',
      '<span class="ti-3">dab</span>',
    ]);
  });

  it("escapes the stream", () => {
    expect(textImageRows([1, 1], 2, "<&")).toEqual(['<span class="ti-1">&lt;&amp;</span>']);
  });
});

describe("lampTransmittance", () => {
  // Four cells across and two down, set on a grid of squares eight a side.
  const ink = TEXT_IMAGE_LEVELS - 1;
  const squares = lampTransmittance(
    [
      [0, 0, ink, ink],
      [0, 0, 0, 0],
    ],
    4,
    8,
    8,
    4,
  );
  const at = (x: number, y: number) => squares[y * 8 + x];

  it("lets less light through ink than through paper", () => {
    expect(at(0, 0)).toBeGreaterThan(0.99);
    expect(at(7, 1)).toBeLessThan(0.8);
    expect(at(7, 1)).toBeGreaterThan(0);
  });

  it("gives each square the cell under it", () => {
    expect(at(3, 1)).toBe(at(0, 0));
    expect(at(4, 0)).toBe(at(7, 1));
    expect(at(4, 2)).toBe(at(0, 0));
  });

  it("leaves the squares off the image open", () => {
    expect(at(4, 4)).toBe(1);
    expect(at(0, 7)).toBe(1);
  });
});
