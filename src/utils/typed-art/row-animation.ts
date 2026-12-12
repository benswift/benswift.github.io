import type { RowTyping } from "./typing-plan";

/** Clip to the inked part of the row. Deck carets follow the same start and timing. */
export function rowAnimation(typing: RowTyping, cols: number, steps: number) {
  const { from, to, origin, delay, duration } = typing;
  const start = origin === "left" ? from : origin === "right" ? to : Math.round((from + to) / 2);
  const clip = (left: number, right: number) => ({
    clipPath: `inset(0 ${100 - (right / cols) * 100}% 0 ${(left / cols) * 100}%)`,
  });
  return {
    start,
    clips: [clip(start, start), clip(from, to)],
    timing: { delay, duration, easing: `steps(${steps})` },
  };
}
