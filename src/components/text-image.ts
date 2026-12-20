// A picture set as a grid of monospace text (TextImage.astro). Each cell's
// tone becomes a level: dark cells are heavy, dark-ink letters, light cells
// fade towards the paper. Pure functions only.

import { renderRows } from "../utils/typed-art/grid";

export const TEXT_IMAGE_LEVELS = 8;

// A monospace cell is this many em wide (Recursive's advance) and 1em tall.
export const CELL_ASPECT = 0.6;

export interface ToneOptions {
  // Treat light pixels as ink (for light-on-dark source images).
  invert?: boolean;
  // Equally spaced source greys, from paper to solid ink.
  palette?: readonly number[];
}

/** Grid rows for a source of this size, so the text keeps its proportions. */
export function gridRows(cols: number, width: number, height: number): number {
  return Math.max(1, Math.round((cols * CELL_ASPECT * height) / width));
}

/**
 * Greyscale pixels (0 black, 255 white) to ink levels (0 paper, LEVELS - 1
 * full ink). Use a fixed palette for artwork and histogram equalisation
 * for photographs.
 */
export function toneLevels(pixels: ArrayLike<number>, opts: ToneOptions = {}): number[] {
  const { invert = false } = opts;
  const ink = Array.from(pixels, (p) => (invert ? p : 255 - p));
  if (opts.palette) {
    const palette = opts.palette;
    return ink.map((v) => palette[Math.round((v / 255) * (palette.length - 1))]);
  }
  const counts = Array.from<number>({ length: 256 }).fill(0);
  for (const v of ink) counts[v]++;
  // How many cells are lighter than each ink value.
  let seen = 0;
  const lighter = counts.map((n) => (seen += n) - n);
  // Scaled so the lightest cells are paper and the darkest full ink.
  const span = ink.length - counts[Math.max(...ink)];
  return ink.map((v) =>
    span === 0
      ? Math.floor(TEXT_IMAGE_LEVELS / 2)
      : Math.round((lighter[v] / span) * (TEXT_IMAGE_LEVELS - 1)),
  );
}

export function textImageRows(levels: readonly number[], cols: number, stream: string): string[] {
  return renderRows(levels, cols, stream, (level, text) => {
    const cells = text.replaceAll(/\p{Script=Han}/gu, '<span class="ti-wide">$&</span>');
    return `<span class="ti-${level}">${cells}</span>`;
  });
}

// The share of a lamp's light (text-image-light.ts) that a cell of full ink
// stops, and a cell of bare paper.
const LAMP_INK = 0.25;
const LAMP_PAPER = 0.006;

/**
 * How much light each square of the lamps' grid lets through. The grid is
 * `size` squares a side and the image takes its top left `across` by `down`.
 * A square rarely sits on one character cell, so it takes the mean of the
 * cells under its four quarters; squares off the image are open air.
 */
export function lampTransmittance(
  rows: readonly (readonly number[])[],
  cols: number,
  size: number,
  across: number,
  down: number,
): Float32Array {
  const through = (x: number, y: number) => {
    const level = rows[Math.floor((y * rows.length) / down)][Math.floor((x * cols) / across)] ?? 0;
    return (1 - LAMP_PAPER) * (1 - (LAMP_INK * level) / (TEXT_IMAGE_LEVELS - 1));
  };
  const squares = new Float32Array(size * size).fill(1);
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      squares[y * size + x] =
        (through(x + 0.25, y + 0.25) +
          through(x + 0.75, y + 0.25) +
          through(x + 0.25, y + 0.75) +
          through(x + 0.75, y + 0.75)) /
        4;
    }
  }
  return squares;
}
