import { describe, expect, it } from "vitest";
import { pickStyle, schedule, TYPING_STYLES } from "./typing-plan";

describe("picture builds", () => {
  it.each(TYPING_STYLES)("can choose %s and avoids repeating it", (style) => {
    const random = () => TYPING_STYLES.indexOf(style) / TYPING_STYLES.length;
    expect(pickStyle(null, null, random)).toBe(style);
    expect(pickStyle(style, null, random)).not.toBe(style);
    expect(pickStyle(style, style, random)).toBe(style);
  });

  const rows = Array.from({ length: 77 }, (_, row) => ({ row, from: 0, to: 128, duration: 500 }));
  it("interlaces widely spaced lines before filling the gaps", () => {
    const plan = schedule(rows, 4000, "interlace", () => 0.5);
    expect(plan[76].delay).toBeLessThan(plan[2].delay);
    expect(plan[74].delay).toBeLessThan(plan[1].delay);
  });
  it("scans one row at a time", () => {
    const plan = schedule(rows, 4000, "scan", () => 0);
    for (const [i, row] of plan.entries()) {
      expect(row.delay).toBeCloseTo(i * row.duration);
    }
    expect(plan.at(-1)!.delay + plan.at(-1)!.duration).toBeCloseTo(4000);
  });
});
