import { describe, expect, it } from "vitest";
import { choosePosts, cloudRows, packTags, type Placement, tagSize } from "./tag-cloud";

const TAGS = [
  { tag: "dev", count: 47 },
  { tag: "ai", count: 45 },
  { tag: "teaching", count: 34 },
  { tag: "livecoding", count: 20 },
  { tag: "web", count: 8 },
  { tag: "visualisation", count: 1 },
  { tag: "art", count: 1 },
];
const OPTIONS = { cols: 72, maxSize: 6, fill: 0.6 };

/** A row's text, with its markup taken out. */
const cellsOf = (row: string) =>
  row
    .replaceAll(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");

const overlap = (a: Placement, b: Placement) =>
  a.col < b.col + b.width &&
  b.col < a.col + a.width &&
  a.row < b.row + b.size &&
  b.row < a.row + a.size;

describe("tagSize", () => {
  it("sets the most used tag largest and a tag used once smallest", () => {
    expect(tagSize(47, 47, 8)).toBe(8);
    expect(tagSize(1, 47, 8)).toBe(2);
    expect(tagSize(12, 47, 8)).toBeGreaterThan(tagSize(3, 47, 8));
  });

  it("sets every tag the same size when each is used once", () => {
    expect(tagSize(1, 1, 8)).toBe(2);
  });
});

describe("packTags", () => {
  it("places every tag inside the grid, none over another", () => {
    const { placements, rows } = packTags(TAGS, OPTIONS);
    expect(placements.map((p) => p.tag).toSorted()).toEqual(TAGS.map((t) => t.tag).toSorted());
    for (const p of placements) {
      expect(p.col).toBeGreaterThanOrEqual(0);
      expect(p.col + p.width).toBeLessThanOrEqual(OPTIONS.cols);
      expect(p.row).toBeGreaterThanOrEqual(0);
      expect(p.row + p.size).toBeLessThanOrEqual(rows);
      expect(p.width).toBe((p.tag.length + 1) * p.size);
    }
    for (const [i, a] of placements.entries()) {
      for (const b of placements.slice(i + 1)) expect(overlap(a, b)).toBe(false);
    }
  });

  it("puts the most used tag nearest the middle", () => {
    const { placements, rows } = packTags(TAGS, OPTIONS);
    const dev = placements.find((p) => p.tag === "dev")!;
    expect(Math.abs(dev.col + dev.width / 2 - OPTIONS.cols / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(dev.row + dev.size / 2 - rows / 2)).toBeLessThanOrEqual(1);
  });

  it("sets a tag too long for the grid smaller, so that it fits", () => {
    const { placements } = packTags([{ tag: "a-very-long-tag-indeed", count: 9 }], {
      cols: 30,
      maxSize: 8,
      fill: 0.5,
    });
    expect(placements[0].size).toBe(1);
  });
});

describe("choosePosts", () => {
  const posts = [
    { title: "one", tags: ["ai"] },
    { title: "two", tags: ["ai"] },
    { title: "three", tags: ["ai", "dev"] },
    { title: "four", tags: ["gigs"] },
  ];

  it("takes a post for every tag before a second for any", () => {
    // Room for three titles, each with its three-cell separator.
    expect(choosePosts(posts, 18).map((post) => post.title)).toEqual(["one", "three", "four"]);
  });

  it("takes every post when there is room", () => {
    expect(choosePosts(posts, 1000)).toEqual(posts);
  });
});

describe("cloudRows", () => {
  const posts = [
    { title: "Fish & chips", tags: ["dev", "web"] },
    { title: "Live set", tags: ["livecoding"] },
  ];
  const { placements, rows } = packTags(TAGS, OPTIONS);
  const lines = cloudRows(placements, OPTIONS.cols, rows, posts);

  it("fills every row of the grid", () => {
    expect(lines).toHaveLength(rows);
    for (const line of lines) expect(cellsOf(line)).toHaveLength(OPTIONS.cols);
  });

  it("leaves each tag's cells blank and runs the titles through the rest", () => {
    for (const { row, col, size, width } of placements) {
      for (let y = row; y < row + size; y++) {
        expect(
          cellsOf(lines[y])
            .slice(col, col + width)
            .trim(),
        ).toBe("");
      }
    }
    expect(lines.map(cellsOf).join("")).toContain("Fish·&·chips·→·Live·set·↗·");
  });

  it("marks each title with its post's tags", () => {
    expect(lines.join("")).toMatch(/<span class="ti-\d" data-tags="dev web">F/);
    expect(lines.join("")).toMatch(/<span class="ti-\d" data-tags="livecoding">L/);
  });
});
