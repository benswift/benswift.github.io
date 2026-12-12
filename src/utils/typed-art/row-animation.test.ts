import { describe, expect, it } from "vitest";
import { rowAnimation } from "./row-animation";

describe("rowAnimation", () => {
  it.each(["left", "centre", "right"] as const)("reveals a partial row from the %s", (origin) => {
    const { start, clips, timing } = rowAnimation(
      { row: 1, from: 2, to: 7, origin, delay: 10, duration: 300 },
      10,
      4,
    );
    expect(start).toBe({ left: 2, centre: 5, right: 7 }[origin]);
    expect(clips[0].clipPath).toBe(`inset(0 ${100 - 10 * start}% 0 ${10 * start}%)`);
    expect(clips[1].clipPath).toBe("inset(0 30% 0 20%)");
    expect(timing).toEqual({ delay: 10, duration: 300, easing: "steps(4)" });
  });
});
