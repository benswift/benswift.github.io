import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../wall";
import { mentions, turnGap } from "./chat";

describe("mentions", () => {
  it.each([
    ["Ben.", "Ben", true],
    ["Ben's", "Ben", true],
    ["Benjamin", "Ben", false],
    ["will", "Will", false],
    ["Ann,", "Mary Ann", true],
    ["Zoë?", "Zoë", true],
    ["anyone", "", false],
  ])("%j, listening out for %j: %s", (word, name, mentioned) => {
    expect(mentions(word, name)).toBe(mentioned);
  });
});

describe("turnGap", () => {
  it("is about a fifth of a second, and sometimes less than nothing", () => {
    const random = mulberry32(1);
    const gaps = Array.from({ length: 500 }, () => turnGap("Well.", random));
    expect(gaps.reduce((a, b) => a + b, 0) / gaps.length).toBeCloseTo(0.24, 1);
    expect(gaps.some((gap) => gap < 0)).toBe(true);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(-0.3);
  });
});
