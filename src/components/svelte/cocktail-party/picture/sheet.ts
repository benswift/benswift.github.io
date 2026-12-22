// Sets the party as a sheet of monospaced text: every word where it can be
// heard, as dark as it is loud there. Pure functions over typed arrays.

import type { Ripples } from "./ripples";

/** Shades from the paper to the darkest ink. */
export const TONES = 16;
/** A cell is this many times as tall as it is wide: a line height of 1.1. */
export const CELL_ASPECT = 1.1 / 0.6;

export interface Sheet {
  cols: number;
  rows: number;
  // One of each per cell: a character code, a tone, and an ink.
  chars: Uint8Array;
  tones: Uint8Array;
  inks: Uint8Array;
  // 1 for paper-coloured letters on ink.
  reversed: Uint8Array;
}

/** Somebody talking, at a place on the sheet in cells. */
export interface Source {
  col: number;
  row: number;
  ink: number;
  ripples: Ripples;
  // How far their usual voice is above the room's noise a metre away, in dB.
  margin: number;
}

/** A name, set in the sheet where the person stands. */
export interface Tag {
  text: string;
  col: number;
  row: number;
  ink: number;
  tone: number;
  reversed?: boolean;
}

export interface SheetScale {
  // Cells across to a metre.
  cellsPerMetre: number;
  // A word this many dB above the noise is in the darkest ink, and one this
  // far below it can't be seen.
  clear: number;
  lost: number;
}

export const SCALE: SheetScale = { cellsPerMetre: 10, clear: 6, lost: -13 };

const SPACE = 32;
const DOT = 183;
// The most a word could be above its speaker's usual level.
const HEADROOM_DB = 22;
// Nobody is closer than this, for loudness.
const NEAREST_METRES = 0.45;

export function makeSheet(cols: number, rows: number): Sheet {
  const cells = () => new Uint8Array(cols * rows);
  return {
    cols,
    rows,
    chars: cells().fill(SPACE),
    tones: cells(),
    inks: cells(),
    reversed: cells(),
  };
}

/** The text in letters the press has: Latin-1, or a dot. */
export function printable(text: string): string {
  return Array.from(text.normalize("NFC"), (char) => {
    const plain = char.codePointAt(0)! > 255 ? char.normalize("NFD").charAt(0) : char;
    return plain.charCodeAt(0) > 255 ? "\u00b7" : plain;
  }).join("");
}

interface Setting {
  at: number;
  length: number;
  text: string;
  tone: number;
  ink: number;
}

/**
 * Finds the words of one speaker's rings, row by row. Where a ring runs along
 * a row for longer than its word, the word is repeated, evenly spaced.
 */
function* settings(source: Source, sheet: Sheet, scale: SheetScale): Generator<Setting> {
  const { cols, rows } = sheet;
  const { col, row, ripples, margin } = source;
  const { cellsPerMetre, clear, lost } = scale;
  const furthest = (db: number) => cellsPerMetre * 10 ** ((db - lost) / 20);
  const radius = Math.min(190, furthest(margin + HEADROOM_DB));
  const top = Math.max(0, Math.ceil(row - radius / CELL_ASPECT));
  const bottom = Math.min(rows - 1, Math.floor(row + radius / CELL_ASPECT));
  for (let y = top; y <= bottom; y++) {
    const dy = (y - row) * CELL_ASPECT;
    const half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
    const left = Math.max(0, Math.ceil(col - half));
    const right = Math.min(cols - 1, Math.floor(col + half));
    let from = left;
    let id = -1;
    for (let x = left; x <= right + 1; x++) {
      const here = x > right ? -2 : ripples.at(Math.hypot(x - col, dy));
      if (here === id) continue;
      if (id >= 0) {
        const { text, loudness, carry, ink = source.ink } = ripples.word(id);
        const room = x - from;
        const copies = Math.max(1, Math.floor((room + 1) / (text.length + 1)));
        const spare = room - copies * text.length;
        for (let copy = 0; copy < copies; copy++) {
          const start = from + copy * text.length + Math.floor((spare * (copy + 0.5)) / copies);
          const centre = Math.hypot(start + text.length / 2 - col, dy) / cellsPerMetre;
          const db = margin + loudness + carry - 20 * Math.log10(Math.max(NEAREST_METRES, centre));
          const tone = ((db - lost) / (clear - lost)) * (TONES - 1);
          if (tone < 0.5 || start < 0 || start + text.length > cols) continue;
          yield {
            at: y * cols + start,
            length: text.length,
            text,
            tone: Math.min(TONES - 1, tone),
            ink,
          };
        }
      }
      from = x;
      id = here;
    }
  }
}

/** Sets the names, then every word that fits beside louder ones. */
export function setSheet(
  sheet: Sheet,
  sources: readonly Source[],
  tags: readonly Tag[],
  scale: SheetScale = SCALE,
): void {
  const { cols, rows, chars, tones, inks, reversed } = sheet;
  chars.fill(DOT);
  tones.fill(1);
  inks.fill(0);
  reversed.fill(0);
  const taken = new Uint8Array(cols * rows);

  for (const { text, col, row, ink, tone, reversed: inverse } of tags) {
    const y = Math.min(rows - 1, Math.max(0, Math.round(row)));
    const start = Math.min(cols - text.length, Math.max(0, Math.round(col - text.length / 2)));
    for (let i = -1; i <= text.length; i++) {
      const x = start + i;
      if (x < 0 || x >= cols) continue;
      const at = y * cols + x;
      const inside = i >= 0 && i < text.length;
      taken[at] = 1;
      chars[at] = inside ? text.charCodeAt(i) : SPACE;
      tones[at] = tone;
      inks[at] = ink;
      reversed[at] = inverse ? 1 : 0;
    }
  }

  // Loudest first, by whole tones: a word is set only where nothing louder is.
  const byTone: Setting[][] = Array.from({ length: TONES }, () => []);
  for (const source of sources) {
    for (const setting of settings(source, sheet, scale)) {
      byTone[Math.round(setting.tone)].push(setting);
    }
  }
  for (const level of byTone.toReversed()) {
    for (const { at, length, text, tone, ink } of level) {
      let free = true;
      for (let i = 0; i < length; i++) if (taken[at + i]) free = false;
      if (!free) continue;
      for (let i = 0; i < length; i++) {
        taken[at + i] = 1;
        chars[at + i] = text.charCodeAt(i);
        tones[at + i] = Math.round(tone);
        inks[at + i] = ink;
      }
      // Keep a space clear on each side, inside the row.
      const x = at % cols;
      for (const [edge, inside] of [
        [at - 1, x > 0],
        [at + length, x + length < cols],
      ] as const) {
        if (inside && !taken[edge]) {
          taken[edge] = 1;
          chars[edge] = SPACE;
        }
      }
    }
  }
}
