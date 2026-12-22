// Sets the party as a sheet of monospaced text: every word where it can be
// heard, as dark as it is loud there. Pure functions over typed arrays.

import { REACH, type Ripples } from "./ripples";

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

/** A name, set where the person stands, or a label, if nobody's in the way. */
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

// The words to be set, by tone. Three numbers each: the cell a word starts at,
// its place in `texts`, and its ink. Kept between frames, there being so many.
const queues: number[][] = Array.from({ length: TONES }, () => []);
const texts: string[] = [];

/** One ring of a speaker's words: which word it is, and how dark. */
interface Ring {
  id: number;
  text: number;
  length: number;
  tone: number;
  ink: number;
}

/** A speaker's rings from the inside out, as far as any of them can be seen. */
function visibleRings({ ripples, margin, ink: own }: Source, scale: SheetScale): Ring[] {
  const { cellsPerMetre, clear, lost } = scale;
  // Rings move out by less than a cell a frame, so they're read half a cell in.
  const within = ripples.head % 1;
  const rings: Ring[] = [];
  let visible = 0;
  let last = -1;
  for (let i = 0; i < REACH - 2; i++) {
    const id = ripples.at(i + within);
    const metres = Math.max(NEAREST_METRES, (i + within - 0.5) / cellsPerMetre);
    let tone = 0;
    let length = 0;
    let ink = own;
    if (id >= 0) {
      const word = ripples.word(id);
      if (id !== last) texts.push(word.text);
      const db = margin + word.loudness + word.carry - 20 * Math.log10(metres);
      tone = Math.min(1, Math.max(0, (db - lost) / (clear - lost))) * (TONES - 1);
      ({ length } = word.text);
      ink = word.ink ?? own;
    }
    if (tone >= 0.5) visible = i + 1;
    rings.push({ id: tone >= 0.5 ? id : -1, text: texts.length - 1, length, tone, ink });
    last = id;
  }
  return rings.slice(0, visible);
}

/**
 * Queues the words of one speaker's rings, row by row. Where a ring runs along
 * a row for longer than its word, the word is repeated, evenly spaced.
 */
function queueWords(source: Source, sheet: Sheet, scale: SheetScale): void {
  const { cols, rows } = sheet;
  const { col, row, ripples } = source;
  const rings = visibleRings(source, scale);
  const radius = rings.length;
  if (radius === 0) return;
  const within = ripples.head % 1;
  const top = Math.max(0, Math.ceil(row - radius / CELL_ASPECT));
  const bottom = Math.min(rows - 1, Math.floor(row + radius / CELL_ASPECT));
  for (let y = top; y <= bottom; y++) {
    const dy = (y - row) * CELL_ASPECT;
    const half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
    const left = Math.max(0, Math.ceil(col - half));
    const right = Math.min(cols - 1, Math.floor(col + half));
    let from = left;
    let ring: Ring | undefined;
    for (let x = left; x <= right + 1; x++) {
      const out = Math.sqrt((x - col) ** 2 + dy * dy);
      const here = x > right ? undefined : rings[Math.max(0, Math.ceil(out - within))];
      if (here?.id === ring?.id && x <= right) continue;
      if (ring && ring.id >= 0) {
        const { text, length, ink } = ring;
        const room = x - from;
        const copies = Math.max(1, Math.floor((room + 1) / (length + 1)));
        const spare = Math.max(0, room - copies * length);
        for (let copy = 0; copy < copies; copy++) {
          const start = from + copy * length + Math.floor((spare * (copy + 0.5)) / copies);
          if (start + length > cols) continue;
          const middle = Math.sqrt((start + length / 2 - col) ** 2 + dy * dy);
          const { tone } = rings[Math.round(middle)] ?? ring;
          queues[Math.round(tone)].push(y * cols + start, text, ink);
        }
      }
      from = x;
      ring = here;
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
    const start = Math.min(cols - text.length, Math.max(0, Math.round(col - text.length / 2)));
    const from = Math.max(0, start - 1);
    const to = Math.min(cols, start + text.length + 1);
    const vacant = (y: number) =>
      y >= 0 && y < rows && !taken.subarray(y * cols + from, y * cols + to).includes(1);
    const here = Math.min(rows - 1, Math.max(0, Math.round(row)));
    // Somebody whose place is taken stands a row or two away. A label gives up.
    const side = row < here ? -1 : 1;
    const steps = inverse ? [0, side, -side, 2 * side, -2 * side] : [0];
    const y = steps.map((step) => here + step).find(vacant) ?? (inverse ? here : undefined);
    if (y === undefined) continue;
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
  for (const queue of queues) queue.length = 0;
  texts.length = 0;
  for (const source of sources) queueWords(source, sheet, scale);
  for (let tone = TONES - 1; tone > 0; tone--) {
    const queue = queues[tone];
    for (let i = 0; i < queue.length; i += 3) {
      const at = queue[i];
      const text = texts[queue[i + 1]];
      const end = at + text.length;
      let free = true;
      for (let k = at; k < end; k++) if (taken[k]) free = false;
      if (!free) continue;
      for (let k = at; k < end; k++) {
        taken[k] = 1;
        chars[k] = text.charCodeAt(k - at);
        tones[k] = tone;
        inks[k] = queue[i + 2];
      }
      // Keep a space clear on each side, inside the row.
      const x = at % cols;
      if (x > 0 && !taken[at - 1]) {
        taken[at - 1] = 1;
        chars[at - 1] = SPACE;
      }
      if (x + text.length < cols && !taken[end]) {
        taken[end] = 1;
        chars[end] = SPACE;
      }
    }
  }
}
