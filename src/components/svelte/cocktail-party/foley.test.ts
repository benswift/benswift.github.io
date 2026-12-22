import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../wall";
import { CHANGES, comping, melody, walkingBass } from "./band";
import { clink, door, pour, tap } from "./foley";

describe.each([
  ["tap", tap],
  ["clink", clink],
  ["pour", pour],
  ["door", door],
])("%s", (_, make) => {
  it("is a sound that starts from silence, stays in range and dies away", () => {
    const samples = make(24000, mulberry32(2));
    const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(peak).toBeGreaterThan(0.03);
    expect(peak).toBeLessThan(1);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(peak / 20);
  });
});

describe("the band", () => {
  it("plays thirty-two bars, and stays on its instruments", () => {
    expect(CHANGES).toHaveLength(64);
    const random = mulberry32(6);
    const bass = walkingBass(3, random);
    expect(bass.map(({ beat }) => beat)).toEqual(Array.from({ length: 128 }, (_, i) => i));
    expect(bass.every(({ pitch }) => pitch >= 28 && pitch <= 53)).toBe(true);
    for (const { beat, pitch } of [...comping(3, random), ...melody(3, random)]) {
      expect(beat).toBeLessThan(130);
      expect(pitch).toBeGreaterThan(54);
      expect(pitch).toBeLessThan(90);
    }
  });
});
