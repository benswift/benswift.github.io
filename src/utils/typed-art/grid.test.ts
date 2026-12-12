import { describe, expect, it } from "vitest";
import { renderRows, textStream } from "./grid";

describe("textStream", () => {
  it("removes wide emoji but preserves the diagonal separator", () => {
    expect(textStream(["Ben🎹", "Swift"])).toBe("Ben·→·Swift·↗·");
  });

  it("joins the phrases with separators and shows spaces as dots", () => {
    expect(textStream(["Ben Swift", "livecoding"])).toBe("Ben·Swift·→·livecoding·↗·");
  });
});

it("counts graphemes before escaping and keeps partial rows", () => {
  expect(renderRows("aabbc", 3, "e\u0301&", (_, text, n) => `[${n}:${text}]`)).toEqual([
    "[2:e\u0301&amp;][1:e\u0301]",
    "[1:&amp;][1:e\u0301]",
  ]);
});
