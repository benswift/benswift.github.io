// A deck background drawn as typed text: one grid of monospace cells covers
// the whole slide, and each slide supplies a tone map saying how much ink
// every cell carries. Pure functions only, shared by the build (which reads
// the artwork) and the page (which types it).

/** The slide canvas astromotion gives Reveal. */
export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

// A cell is 0.6em wide (Recursive's advance), so 240 of them span the canvas
// and the 81 rows give cells close to the face's own proportions.
export const GRID_COLS = 240;
export const GRID_ROWS = 81;

// The artwork is read at this many samples per cell, so a shape's edge counts
// for the share of the cell it covers.
export const SAMPLES_X = 4;
export const SAMPLES_Y = 6;

// Cell codes. Letters, so a run-length count can follow one as digits.
export const BLANK = "a";
const INK = ["c", "d", "e"] as const;

// The share of a cell inked at which each ink level starts; below the first,
// the cell stays paper.
const INK_FROM = [0.1, 0.4, 0.72] as const;

// The artwork is paper from this luminance up and solid ink from INK_SOLID
// down.
const INK_PAPER = 0.8;
const INK_SOLID = 0.25;

const luminance = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/**
 * Whether these pixels are artwork for the grid: flat dark shapes on a white
 * ground. Anything else (a photograph, a screenshot) stays an image.
 */
export function isStencil(rgb: ArrayLike<number>): boolean {
  let light = 0;
  let black = 0;
  const total = rgb.length / 3;
  for (let i = 0; i < rgb.length; i += 3) {
    const l = luminance(rgb[i], rgb[i + 1], rgb[i + 2]);
    if (l < 0.3) black++;
    if (l > 0.85) light++;
  }
  return light / total > 0.25 && (light + black) / total > 0.8;
}

const cellLevel = (inked: number) => {
  const level = INK_FROM.findLastIndex((from) => inked >= from);
  return level === -1 ? BLANK : INK[level];
};

/**
 * One code per cell for flat dark shapes on a white ground, sampled at
 * SAMPLES_X by SAMPLES_Y pixels a cell: the ink level is how dark the cell is
 * on average, so a shape's edge steps down through the lighter levels.
 */
export function inkCodes(rgb: ArrayLike<number>, cols: number, rows: number): string {
  const width = cols * SAMPLES_X;
  const samples = SAMPLES_X * SAMPLES_Y;
  let codes = "";
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let inked = 0;
      for (let y = 0; y < SAMPLES_Y; y++) {
        for (let x = 0; x < SAMPLES_X; x++) {
          const i = ((row * SAMPLES_Y + y) * width + col * SAMPLES_X + x) * 3;
          const l = luminance(rgb[i], rgb[i + 1], rgb[i + 2]);
          inked += Math.min(1, Math.max(0, (INK_PAPER - l) / (INK_PAPER - INK_SOLID)));
        }
      }
      codes += cellLevel(inked / samples);
    }
  }
  return codes;
}

/** A blank slide's worth of cells. */
export const blankCodes = () => BLANK.repeat(GRID_COLS * GRID_ROWS);

/**
 * Lay a picture `cols` wide and the full height of the slide into `base`,
 * starting at column `col`.
 */
export function placeCodes(base: string, part: string, col: number, cols: number): string {
  let out = "";
  for (let row = 0; row < GRID_ROWS; row++) {
    const start = row * GRID_COLS;
    out +=
      base.slice(start, start + col) +
      part.slice(row * cols, (row + 1) * cols) +
      base.slice(start + col + cols, start + GRID_COLS);
  }
  return out;
}

/** `aaaabbc` as `a4b2c`. */
export function encodeRuns(codes: string): string {
  return codes.replaceAll(/([a-z])\1*/g, (run, code: string) =>
    run.length === 1 ? code : `${code}${run.length}`,
  );
}

export function decodeRuns(runs: string): string {
  return runs.replaceAll(/([a-z])(\d+)/g, (_, code: string, count: string) =>
    code.repeat(Number(count)),
  );
}

/** A rectangle on the slide canvas, in canvas pixels. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Blank every cell a box touches, and a margin of `pad` cells around it, so
 * slide text sits on bare paper.
 */
export function clearBoxes(codes: string, boxes: readonly Box[], pad = 1): string {
  const cellW = CANVAS_WIDTH / GRID_COLS;
  const cellH = CANVAS_HEIGHT / GRID_ROWS;
  const cells = codes.split("");
  for (const box of boxes) {
    const c0 = Math.max(0, Math.floor(box.left / cellW) - pad * 2);
    const c1 = Math.min(GRID_COLS - 1, Math.ceil(box.right / cellW) - 1 + pad * 2);
    const r0 = Math.max(0, Math.floor(box.top / cellH) - pad);
    const r1 = Math.min(GRID_ROWS - 1, Math.ceil(box.bottom / cellH) - 1 + pad);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) cells[r * GRID_COLS + c] = BLANK;
    }
  }
  return cells.join("");
}

// Keep the second ink inside the stencil. A copy shifted up and left
// leaves a coloured strip on the lower-right edges, including cut-outs.
export function twoInks(codes: string): string {
  const edge: Record<string, string> = { c: "f", d: "g", e: "h" };
  return Array.from(codes, (code, i) => {
    if (code === BLANK) return code;
    const shifted = i + 2 * GRID_COLS + 3;
    const exposed =
      i % GRID_COLS >= GRID_COLS - 3 || shifted >= codes.length || codes[shifted] === BLANK;
    return exposed ? edge[code] : code;
  }).join("");
}

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * One HTML string per grid row: the stream's characters in reading order,
 * each run of cells at one level in a span, and paper cells left as spaces.
 */
export function gridRowsHtml(codes: string, stream: string): string[] {
  const chars = Array.from(new Intl.Segmenter().segment(stream), (s) => s.segment);
  const rows: string[] = [];
  for (let start = 0; start < codes.length; start += GRID_COLS) {
    let html = "";
    let i = start;
    const end = Math.min(start + GRID_COLS, codes.length);
    while (i < end) {
      const code = codes[i];
      const from = i;
      let run = "";
      for (; i < end && codes[i] === code; i++) run += chars[i % chars.length];
      html +=
        code === BLANK
          ? " ".repeat(i - from)
          : `<span class="tb-${code}">${escapeHtml(run)}</span>`;
    }
    rows.push(html);
  }
  return rows;
}

/** One row of the grid being typed, or deleted, across some of its cells. */
export interface RowTyping {
  row: number;
  // From column `from` up to, not including, `to`.
  from: number;
  to: number;
  // Where in that span the typing starts.
  origin: "left" | "right" | "centre";
  delay: number;
  duration: number;
}

interface Pace {
  // The whole pass takes about this long.
  total: number;
  msPerCell: number;
  rowMin: number;
  rowMax: number;
}

// Deleting the old picture is quick, so the new slide's text is clear of it
// almost at once; typing the new one is slow enough to watch.
export const ERASE: Pace = { total: 420, msPerCell: 1.1, rowMin: 70, rowMax: 200 };
export const TYPE: Pace = { total: 1500, msPerCell: 3.2, rowMin: 140, rowMax: 460 };

/**
 * The ways a picture is typed, one picked at random for each slide:
 *
 * - typists: five typists at once, each working down a band of rows
 * - shuttle: two print heads working down the page, typing one row left to
 *   right and the next right to left
 * - scatter: the rows in no order at all
 * - bloom: from the middle row outwards, each row from its middle outwards
 */
export const TYPING_STYLES = ["typists", "shuttle", "scatter", "bloom"] as const;
export type TypingStyle = (typeof TYPING_STYLES)[number];

// How far into the pass the last typist or print head may start.
const START_SPREAD = 0.18;

type Row = Omit<RowTyping, "delay" | "origin">;
type Start = Pick<RowTyping, "delay" | "origin">;

/** The inked rows of a tone map, each with the span of cells its ink covers. */
function inkedRows(codes: string, pace: Pace): Row[] {
  const rows = [];
  for (let row = 0; row < GRID_ROWS; row++) {
    const cells = codes.slice(row * GRID_COLS, (row + 1) * GRID_COLS);
    const from = cells.search(/[^a]/);
    if (from === -1) continue;
    const to = cells.search(/a*$/);
    const duration = Math.min(pace.rowMax, Math.max(pace.rowMin, (to - from) * pace.msPerCell));
    rows.push({ row, from, to, duration });
  }
  return rows;
}

/**
 * Rows shared out among `heads` bands of uneven size, each band worked from
 * the top down, the next row starting when `overlap` of the last is done.
 */
function banded(
  rows: Row[],
  pace: Pace,
  random: () => number,
  heads: number,
  overlap: number,
  shuttle: boolean,
): Start[] {
  const cuts = new Set<number>([0]);
  for (let i = 0; cuts.size < Math.min(heads, rows.length) && i < heads * 8; i++) {
    cuts.add(Math.floor(random() * rows.length));
  }
  const bands = [...cuts].toSorted((a, b) => a - b);
  const starts: Start[] = [];
  bands.forEach((first, band) => {
    let delay = random() * START_SPREAD * pace.total;
    rows.slice(first, bands[band + 1] ?? rows.length).forEach((row, i) => {
      starts.push({ delay, origin: shuttle && i % 2 === 1 ? "right" : "left" });
      delay += row.duration * overlap * (0.7 + random() * 0.6);
    });
  });
  return starts;
}

/** When, and from which end, each inked row of `codes` is typed. */
function schedule(
  codes: string,
  pace: Pace,
  style: TypingStyle,
  random: () => number,
): RowTyping[] {
  const rows = inkedRows(codes, pace);
  if (rows.length === 0) return [];
  const middle = (rows.length - 1) / 2;
  const starts: Start[] =
    style === "typists"
      ? banded(rows, pace, random, 5, 0.45, false)
      : style === "shuttle"
        ? banded(rows, pace, random, 2, 0.8, true)
        : style === "scatter"
          ? rows.map(() => ({ delay: random(), origin: random() < 0.5 ? "left" : "right" }))
          : rows.map((_, i) => ({
              delay: Math.abs(i - middle) + random() * 0.8,
              origin: "centre",
            }));

  // Stretch or squeeze the starts so the last row finishes on time.
  const latest = Math.max(...starts.map((start) => start.delay));
  const room = Math.max(0, pace.total - Math.max(...rows.map((row) => row.duration)));
  const scale = latest === 0 ? 0 : room / latest;
  return rows.map((row, i) => ({ ...row, ...starts[i], delay: starts[i].delay * scale }));
}

/**
 * A schedule for retyping the grid from one tone map to another: the old
 * picture's rows to delete and the new one's to type, both under way at once.
 * `random` returns numbers in [0, 1).
 */
export function typingPlan(
  before: string,
  after: string,
  style: TypingStyle,
  random: () => number,
) {
  return {
    erase: schedule(before, ERASE, "typists", random),
    type: schedule(after, TYPE, style, random),
  };
}
