import remarkParse from "remark-parse";
import remarkSmartypants from "remark-smartypants";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import { describe, expect, it } from "vitest";
import { remarkYearApostrophes } from "./remark-year-apostrophes";

function typeset(markdown: string): string {
  const processor = unified().use(remarkParse).use(remarkYearApostrophes).use(remarkSmartypants);
  let text = "";
  visit(processor.runSync(processor.parse(markdown)), (node) => {
    if ("value" in node) text += String(node.value);
  });
  return text;
}

describe("remarkYearApostrophes", () => {
  it.each([
    ["from ITiCSE '17. It was", "from ITiCSE ’17. It was"],
    ["Summer of '16/17, '17/18 and '18/19", "Summer of ’16/17, ’17/18 and ’18/19"],
    ["(ICLC '20) and Jan '13", "(ICLC ’20) and Jan ’13"],
    ["'93 was a good year", "’93 was a good year"],
    ["the '80s", "the ’80s"],
  ])("sets an apostrophe in %s", (markdown, expected) => {
    expect(typeset(markdown)).toBe(expected);
  });

  it("leaves other quotes and code to smartypants", () => {
    expect(typeset("don't say 'hello' or '2020 vision'")).toBe(
      "don’t say ‘hello’ or ‘2020 vision’",
    );
    expect(typeset("`LENS '21`")).toBe("LENS '21");
  });
});
