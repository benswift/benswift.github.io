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
