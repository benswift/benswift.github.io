// The blog's tags set on a grid of monospace text (TagCloud.astro). Each tag
// is real text at a whole multiple of the grid's cell, so it stays on the
// grid, and post titles run through the cells the tags leave free. Pure
// functions only.

import { escapeHtml, textStream } from "../utils/typed-art/grid";
import { CELL_ASPECT } from "./text-image";

export interface TagCount {
  tag: string;
  count: number;
}

/** A tag's place on the grid: its top-left cell and its size in cells. */
export interface Placement extends TagCount {
  // How many cells tall each letter is, and so how many wide.
  size: number;
  col: number;
  row: number;
  // The whole label, `#` included, in cells.
  width: number;
}

export interface CloudPost {
  title: string;
  tags: readonly string[];
}

export interface CloudOptions {
  cols: number;
  // The size of the most used tag; a tag used once is MIN_SIZE.
  maxSize: number;
  // The share of the grid's cells the tags take, margins included, if they
  // pack that tightly; the grid gains rows until they all fit.
  fill: number;
}

const MIN_SIZE = 2;
// Blank cells kept clear on either side of a tag, and rows kept clear under
// it, where its descenders reach.
const MARGIN = 1;
const LEADING = 1;
// The ground's two tones, turn about by title, and a tag's own box.
const GROUND = [1, 2];
const BOX = 3;

/** A label's length in characters, with its `#`. */
const labelLength = (tag: string) => tag.length + 1;

/** Letter size by the square root of the count, so area follows use. */
export function tagSize(count: number, most: number, maxSize: number): number {
  if (most <= 1) return MIN_SIZE;
  const share = Math.sqrt((count - 1) / (most - 1));
  return Math.round(MIN_SIZE + (maxSize - MIN_SIZE) * share);
}

/**
 * Places every tag on a grid `cols` wide, the most used first and nearest
 * the middle, and the rest as close to the middle as they fit. The grid has
 * as many rows as that takes.
 */
export function packTags(
  tags: readonly TagCount[],
  { cols, maxSize, fill }: CloudOptions,
): { placements: Placement[]; rows: number } {
  const most = Math.max(0, ...tags.map((tag) => tag.count));
  const sized = tags
    .map((tag) => {
      const length = labelLength(tag.tag);
      const size = Math.max(
        1,
        Math.min(tagSize(tag.count, most, maxSize), Math.floor((cols - 2 * MARGIN) / length)),
      );
      if (length + 2 * MARGIN > cols) throw new Error(`#${tag.tag} is wider than the grid`);
      return { ...tag, size, width: length * size };
    })
    .toSorted((a, b) => b.size - a.size || b.count - a.count || a.tag.localeCompare(b.tag));

  const area = sized.reduce((sum, tag) => sum + (tag.width + 2 * MARGIN) * (tag.size + LEADING), 0);
  for (let rows = Math.max(1, Math.ceil(area / (cols * fill))); ; rows++) {
    const placements = pack(sized, cols, rows);
    if (placements) return { placements, rows };
  }
}

function pack(
  sized: readonly Omit<Placement, "col" | "row">[],
  cols: number,
  rows: number,
): Placement[] | null {
  const taken = new Uint8Array(cols * rows);
  const free = (col: number, row: number, width: number, height: number) => {
    for (let y = row; y < row + height; y++) {
      for (let x = col; x < col + width; x++) if (taken[y * cols + x]) return false;
    }
    return true;
  };
  const placements: Placement[] = [];
  for (const tag of sized) {
    const width = tag.width + 2 * MARGIN;
    const height = tag.size + LEADING;
    let best: { col: number; row: number; distance: number } | undefined;
    for (let row = 0; row + height <= rows; row++) {
      for (let col = 0; col + width <= cols; col++) {
        // Measured on the page, where a cell is narrower than it is tall.
        const dx = (col + width / 2 - cols / 2) * CELL_ASPECT;
        const dy = row + tag.size / 2 - rows / 2;
        const distance = dx * dx + dy * dy;
        if (best && distance >= best.distance) continue;
        if (free(col, row, width, height)) best = { col, row, distance };
      }
    }
    if (!best) return null;
    for (let y = best.row; y < best.row + height; y++) {
      taken.fill(1, y * cols + best.col, y * cols + best.col + width);
    }
    placements.push({ ...tag, col: best.col + MARGIN, row: best.row });
  }
  return placements;
}

/**
 * The posts whose titles fit in `room` cells, in the order given. Each tag's
 * first post is taken before any tag's second, and so on, so that every tag
 * has titles of its own in the lettering.
 */
export function choosePosts<T extends CloudPost>(posts: readonly T[], room: number): T[] {
  const byTag = new Map<string, T[]>();
  for (const post of posts) {
    for (const tag of post.tags) byTag.set(tag, [...(byTag.get(tag) ?? []), post]);
  }
  const turns = Math.max(0, ...Array.from(byTag.values(), (tagged) => tagged.length));
  const wanted = new Set<T>();
  for (let turn = 0; turn < turns; turn++) {
    for (const tagged of byTag.values()) if (tagged[turn]) wanted.add(tagged[turn]);
  }
  for (const post of posts) wanted.add(post);

  const chosen = new Set<T>();
  let left = room;
  for (const post of wanted) {
    if (left <= 0) break;
    chosen.add(post);
    left -= streamLength(post.title);
  }
  return posts.filter((post) => chosen.has(post));
}

const segments = (text: string) => Array.from(new Intl.Segmenter().segment(text), (s) => s.segment);

/** How many cells a title takes in the stream, with its separator. */
const streamLength = (title: string) => segments(textStream([title])).length;

/**
 * The grid's rows as HTML. Post titles fill the cells around the tags, each
 * run of a title carrying its post's tags in `data-tags`, and a tag's own
 * cells are blank at the tone the lamps take for its ink.
 */
export function cloudRows(
  placements: readonly Placement[],
  cols: number,
  rows: number,
  posts: readonly CloudPost[],
): string[] {
  if (posts.length === 0) throw new Error("A tag cloud needs at least one post");
  // What stands in each cell: -1 for a tag's box, -2 for its margin, and
  // otherwise the cell's place in the stream.
  const cells = new Int32Array(cols * rows);
  for (const { col, row, size, width } of placements) {
    for (let y = row; y < row + size + LEADING; y++) {
      cells.fill(-2, y * cols + col - MARGIN, y * cols + col + width + MARGIN);
      if (y < row + size) cells.fill(-1, y * cols + col, y * cols + col + width);
    }
  }
  const shown = choosePosts(posts, cells.filter((cell) => cell === 0).length);
  // Which post each character of the stream belongs to; -1 for a separator.
  const chars = segments(textStream(shown.map((post) => post.title)));
  const owners = shown.flatMap((post, i) => {
    const length = streamLength(post.title);
    return Array.from({ length }, (_, at) => (at < length - 3 ? i : -1));
  });
  let next = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] === 0) cells[i] = next++ % chars.length;

  const kind = (cell: number) => (cell < 0 ? cell : owners[cell]);
  return Array.from({ length: rows }, (_, row) => {
    let html = "";
    let i = row * cols;
    const end = i + cols;
    while (i < end) {
      const from = i;
      const run = kind(cells[i]);
      const blank = cells[i] < 0;
      while (i < end && cells[i] < 0 === blank && kind(cells[i]) === run) i++;
      if (blank) {
        html += `<span class="ti-${run === -1 ? BOX : 0}">${" ".repeat(i - from)}</span>`;
        continue;
      }
      const text = Array.from(cells.subarray(from, i), (cell) => chars[cell]).join("");
      const lettering = escapeHtml(text).replaceAll(
        /\p{Script=Han}/gu,
        '<span class="ti-wide">$&</span>',
      );
      html +=
        run === -1
          ? `<span class="ti-${GROUND[0]}">${lettering}</span>`
          : `<span class="ti-${GROUND[run % GROUND.length]}" data-tags="${escapeHtml(shown[run].tags.join(" "))}">${lettering}</span>`;
    }
    return html;
  });
}
