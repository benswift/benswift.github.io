import { describe, expect, it } from "vitest";
import { fluence, makeField } from "./radiance";

const SIZE = 64;
const at = (x: number, y: number) => y * SIZE + x;

function grid(fill: number, set: (cells: Float32Array) => void = () => {}) {
  const cells = new Float32Array(SIZE * SIZE).fill(fill);
  set(cells);
  return cells;
}

const lamp = (x: number, y: number) => grid(0, (cells) => (cells[at(x, y)] = 1));

describe("fluence", () => {
  it("fades with distance from a lamp in open space, the same in every direction", () => {
    const light = fluence(makeField(SIZE, SIZE, grid(1)), lamp(32, 32));
    const near = light[at(40, 32)];
    expect(near).toBeGreaterThan(0);
    // Light in a plane spreads round a circle, so it falls off as 1 / r.
    expect(light[at(48, 32)] / near).toBeCloseTo(0.5, 1);
    for (const [x, y] of [
      [24, 32],
      [32, 40],
      [32, 24],
    ]) {
      expect(light[at(x, y)] / near).toBeCloseTo(1, 1);
    }
    // 6 across and 5 up is 7.8 cells away. A one-cell lamp is a little
    // brighter along the axes, so allow a tenth.
    const diagonal = (light[at(38, 37)] / near) * (Math.hypot(6, 5) / 8);
    expect(diagonal).toBeGreaterThan(0.9);
    expect(diagonal).toBeLessThan(1.1);
  });

  it("leaves a shadow behind a wall", () => {
    const wall = grid(1, (cells) => {
      for (let y = 20; y < 44; y++) cells[at(40, y)] = 0;
    });
    const open = fluence(makeField(SIZE, SIZE, grid(1)), lamp(32, 32));
    const light = fluence(makeField(SIZE, SIZE, wall), lamp(32, 32));
    expect(light[at(50, 32)]).toBeLessThan(open[at(50, 32)] * 0.02);
    // The wall itself is lit on the lamp's side, and the far side is as before.
    expect(light[at(40, 32)]).toBeGreaterThan(open[at(50, 32)]);
    expect(light[at(14, 32)]).toBeCloseTo(open[at(14, 32)], 5);
  });

  it("dims the light by the share each cell lets through", () => {
    const fog = grid(1, (cells) => {
      for (let y = 0; y < SIZE; y++) for (let x = 36; x < 40; x++) cells[at(x, y)] = 0.5;
    });
    const open = fluence(makeField(SIZE, SIZE, grid(1)), lamp(32, 32));
    const light = fluence(makeField(SIZE, SIZE, fog), lamp(32, 32));
    expect(light[at(48, 32)] / open[at(48, 32)]).toBeCloseTo(0.5 ** 4, 2);
  });

  it("carries as much light from a to b as from b to a", () => {
    const random = (() => {
      let seed = 7;
      return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    })();
    const field = makeField(
      SIZE,
      SIZE,
      grid(1, (cells) => cells.forEach((_, i) => (cells[i] = random()))),
    );
    const there = fluence(field, lamp(9, 50))[at(41, 22)];
    const back = fluence(field, lamp(41, 22))[at(9, 50)];
    expect(there).toBeGreaterThan(0);
    expect(back / there).toBeCloseTo(1, 4);
  });

  it("lights a wide grid as it does the same grid set in a square of open air", () => {
    const DOWN = 36;
    const random = (() => {
      let seed = 11;
      return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    })();
    const wide = Float32Array.from({ length: SIZE * DOWN }, () => (random() < 0.2 ? 0.3 : 1));
    const glow = new Float32Array(SIZE * DOWN);
    glow[at(12, 30)] = glow[at(50, 5)] = 1;
    const square = grid(1, (cells) => cells.set(wide));
    const expected = fluence(
      makeField(SIZE, SIZE, square),
      grid(0, (cells) => cells.set(glow)),
    );
    const light = fluence(makeField(SIZE, DOWN, wide), glow);
    expect(light.length).toBe(SIZE * DOWN);
    for (const [x, y] of [
      [12, 31],
      [40, 20],
      [63, 35],
      [0, 0],
    ]) {
      expect(light[at(x, y)]).toBeGreaterThan(0);
      expect(light[at(x, y)] / expected[at(x, y)]).toBeCloseTo(1, 4);
    }
  });

  it("adds the light of two lamps", () => {
    const field = makeField(SIZE, SIZE, grid(1));
    const one = fluence(field, lamp(10, 10)).slice();
    const other = fluence(field, lamp(50, 40)).slice();
    const both = fluence(
      field,
      grid(0, (cells) => (cells[at(10, 10)] = cells[at(50, 40)] = 1)),
    );
    expect(both[at(30, 30)]).toBeCloseTo(one[at(30, 30)] + other[at(30, 30)], 5);
  });
});
