import { describe, expect, it } from "vitest";
import { transmittance } from "./lamps";

describe("transmittance", () => {
  // Ink in the top right quarter of a scene twice as wide as it is tall, set
  // on a grid of squares eight a side.
  const squares = transmittance((x, y) => (x >= 0.5 && y < 0.5 ? 1 : 0), 8, 8, 4);
  const at = (x: number, y: number) => squares[y * 8 + x];

  it("lets less light through ink than through paper", () => {
    expect(at(0, 0)).toBeGreaterThan(0.99);
    expect(at(7, 1)).toBeLessThan(0.8);
    expect(at(7, 1)).toBeGreaterThan(0);
  });

  it("gives each square the ink under it", () => {
    expect(at(3, 1)).toBe(at(0, 0));
    expect(at(4, 0)).toBe(at(7, 1));
    expect(at(4, 2)).toBe(at(0, 0));
  });

  it("gives a square half over ink a share of it", () => {
    const edge = transmittance((x) => (x >= 0.5 ? 1 : 0), 8, 7, 4);
    expect(edge[3]).toBeLessThan(edge[0]);
    expect(edge[3]).toBeGreaterThan(edge[6]);
  });

  it("leaves the squares off the scene open", () => {
    expect(at(4, 4)).toBe(1);
    expect(at(0, 7)).toBe(1);
  });
});
