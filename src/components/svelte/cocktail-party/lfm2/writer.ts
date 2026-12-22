// Turns the language model into a room full of conversations. Every pass of the
// model adds one token to each scene being written. Who speaks next is decided
// here and not by the model: at the end of each line the next speaker's name is
// fed in, so a scene never loses track of its cast.

import { MAX_SLOTS } from "./kernels";
import type { Shortlist, Slot } from "./model";
import type { Tokenizer } from "./tokenizer";

export interface Turn {
  speaker: string;
  // Words put in the speaker's mouth, for the model to carry on from.
  opening?: string;
  // The opening is all they say.
  complete?: boolean;
}

export interface Scene {
  id: number;
  // Follows the shared prefix, up to the first speaker's name.
  prompt: string;
  turns: readonly Turn[];
  // Words nobody may say in this scene.
  never?: readonly string[];
}

export interface Line {
  scene: number;
  turn: number;
  speaker: string;
  text: string;
}

export interface Style {
  temperature: number;
  // Tokens less likely than this share of the likeliest are never picked.
  minP: number;
  // How much a word already in the scene is marked down.
  repetition: number;
}

export const PARTY_STYLE: Style = { temperature: 0.95, minP: 0.07, repetition: 1.12 };

// Taken off the logit of a word the writer was asked to avoid.
const DISCOURAGEMENT = 6;

// A line this long ends at its next full stop, or here if there isn't one.
const LONG_LINE = 24;
const LONGEST_LINE = 44;

/** Which tokens can be spoken: plain English words and punctuation. */
export function speakable(tokenizer: Tokenizer): Uint8Array {
  return Uint8Array.from({ length: tokenizer.size }, (_, id) => {
    if (tokenizer.isSpecial(id)) return 0;
    const text = tokenizer.decode([id]);
    return /^[A-Za-z0-9 ,.!?'’\n—-]+$/.test(text) && !/\d{3}|--|\.\./.test(text) ? 1 : 0;
  });
}

/** The words given, with and without a space before them, as single tokens. */
export function wordTokens(tokenizer: Tokenizer, words: readonly string[]): Set<number> {
  return new Set(
    words
      .flatMap((word) => [word, ` ${word}`])
      .map((word) => tokenizer.encode(word))
      .filter((ids) => ids.length === 1)
      .flat(),
  );
}

export interface Constraints {
  allowed: Uint8Array;
  // Already said in this scene.
  used: ReadonlySet<number>;
  // Possible, but only if nothing else will do.
  avoid: ReadonlySet<number>;
  never: ReadonlySet<number>;
}

export function sample(
  { ids, logits }: Shortlist,
  { allowed, used, avoid, never }: Constraints,
  { temperature, minP, repetition }: Style,
  random: () => number,
): number {
  const scores = logits.map((logit, i) => {
    const id = ids[i];
    if (!allowed[id] || never.has(id)) return -Infinity;
    const repeated = used.has(id) ? (logit > 0 ? logit / repetition : logit * repetition) : logit;
    return (repeated - (avoid.has(id) ? DISCOURAGEMENT : 0)) / temperature;
  });
  const best = scores.reduce((a, b) => Math.max(a, b), -Infinity);
  const cutoff = best + Math.log(minP);
  let total = 0;
  const weights = scores.map((score) => {
    const weight = score >= cutoff ? Math.exp(score - best) : 0;
    total += weight;
    return weight;
  });
  let left = random() * total;
  for (const [i, weight] of weights.entries()) {
    if (weight === 0) continue;
    left -= weight;
    if (left <= 0) return ids[i];
  }
  return ids[scores.indexOf(best)];
}

/** A line as it should be said, or an empty string if there's nothing to say. */
export function tidy(raw: string): string {
  const text = raw
    .replaceAll("’", "'")
    .replaceAll(/\s*—\s*/g, " — ")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/ ([,.!?])/g, "$1")
    .replaceAll(/([,.!?])[,.]+/g, "$1")
    // Quotation marks are heard, not seen.
    .replaceAll(/(^|\s)'(?=\w)/g, "$1")
    .replace(/^[\s,.!?'—-]+/, "")
    .replace(/(?<=[.!?])[\s'—-]+$/, "")
    .trim();
  if (!/[A-Za-z]/.test(text)) return "";
  // A line cut off for length goes back to its last whole sentence.
  if (/[.!?]$/.test(text)) return text;
  const whole = /^.*[.!?](?= )/.exec(text)?.[0];
  return whole && whole.length > text.length / 2 ? whole : `${text.replace(/[\s,'—-]+$/, "")}.`;
}

interface Row {
  scene: Scene;
  turn: number;
  pos: number;
  // Tokens to feed in before the model has its say.
  pending: number[];
  line: number[];
  used: Set<number>;
  never: ReadonlySet<number>;
}

export interface WriterModel {
  shape: { rows: number; prefix: number; own: number };
  run: (slots: readonly Slot[]) => Promise<Shortlist[]>;
  rewind: (row: number) => void;
}

export interface WriterOptions {
  // Words to use only as a last resort, and words not to use at all.
  avoid?: readonly string[];
  never?: readonly string[];
  style?: Style;
  random?: () => number;
}

export class Writer {
  readonly #model: WriterModel;
  readonly #tokenizer: Tokenizer;
  readonly #allowed: Uint8Array;
  readonly #avoid: ReadonlySet<number>;
  readonly #never: ReadonlySet<number>;
  readonly #style: Style;
  readonly #random: () => number;
  readonly #rows: (Row | undefined)[];
  readonly #waiting: Scene[] = [];

  constructor(model: WriterModel, tokenizer: Tokenizer, options: WriterOptions = {}) {
    this.#model = model;
    this.#tokenizer = tokenizer;
    this.#allowed = speakable(tokenizer);
    this.#avoid = wordTokens(tokenizer, options.avoid ?? []);
    this.#never = wordTokens(tokenizer, options.never ?? []);
    this.#style = options.style ?? PARTY_STYLE;
    this.#random = options.random ?? Math.random;
    this.#rows = Array.from({ length: model.shape.rows });
  }

  get busy(): boolean {
    return this.#waiting.length > 0 || this.#rows.some(Boolean);
  }

  /** How many scenes are being written. */
  get scenes(): number {
    return this.#rows.filter(Boolean).length;
  }

  add(scene: Scene): void {
    this.#waiting.push(scene);
  }

  /** Stops writing a scene, and forgets it if it hasn't been started. */
  drop(id: number): void {
    const waiting = this.#waiting.findIndex((scene) => scene.id === id);
    if (waiting >= 0) this.#waiting.splice(waiting, 1);
    const row = this.#rows.findIndex((r) => r?.scene.id === id);
    if (row >= 0) this.#rows[row] = undefined;
  }

  /**
   * Hands over to the next speaker, by name. Lines that are already complete
   * are returned, and the turn moves on to somebody with something to add.
   */
  #cue(row: Row): Line[] {
    const lines: Line[] = [];
    for (; row.turn < row.scene.turns.length; row.turn++) {
      const { speaker, opening, complete } = row.scene.turns[row.turn];
      const words = `${speaker}:${opening ? ` ${opening}` : ""}`;
      row.pending.push(...this.#tokenizer.encode(complete ? `${words}\n` : words));
      if (!complete) break;
      lines.push({ scene: row.scene.id, turn: row.turn, speaker, text: opening ?? "" });
    }
    return lines;
  }

  #seat(): Line[] {
    const lines: Line[] = [];
    for (const [i, row] of this.#rows.entries()) {
      if (row || this.#waiting.length === 0) continue;
      const scene = this.#waiting.shift()!;
      this.#model.rewind(i);
      const seated: Row = {
        scene,
        turn: 0,
        pos: this.#model.shape.prefix,
        pending: this.#tokenizer.encode(scene.prompt),
        line: [],
        used: new Set(),
        never: this.#never.union(wordTokens(this.#tokenizer, scene.never ?? [])),
      };
      lines.push(...this.#cue(seated));
      this.#rows[i] = seated;
    }
    return lines;
  }

  /**
   * One pass of the model: the next token of every scene under way, and as
   * much of the new scenes' prompts as fits beside them. Returns the lines
   * that finished, and the scenes that did.
   */
  async step(): Promise<{ lines: Line[]; done: number[] }> {
    const lines = this.#seat();
    const active = [...this.#rows.entries()].filter((entry): entry is [number, Row] => !!entry[1]);
    // Scenes being written go first; what's left is for reading prompts.
    const order = active.toSorted(([, a], [, b]) => a.pending.length - b.pending.length);
    const slots: Slot[] = [];
    const asked: Row[] = [];
    let owed = order.length;
    for (const [i, row] of order) {
      owed--;
      const room = MAX_SLOTS - slots.length - owed;
      const tokens = row.pending.splice(0, room);
      for (const [k, token] of tokens.entries()) {
        const want = row.pending.length === 0 && k === tokens.length - 1;
        if (want) asked.push(row);
        slots.push({ token, row: i, pos: row.pos++, want });
      }
    }
    if (slots.length === 0) return { lines, done: [] };

    const shortlists = await this.#model.run(slots);
    const done: number[] = [];
    for (const [k, row] of asked.entries()) {
      const at = this.#rows.indexOf(row);
      // Dropped while the pass was running.
      if (at < 0) continue;
      lines.push(...this.#advance(row, shortlists[k]));
      if (row.turn === row.scene.turns.length) {
        done.push(row.scene.id);
        this.#rows[at] = undefined;
      }
    }
    return { lines, done };
  }

  /** Takes a row's next token. If that ends the line, returns it. */
  #advance(row: Row, shortlist: Shortlist): Line[] {
    const { prefix, own } = this.#model.shape;
    const constraints = {
      allowed: this.#allowed,
      used: row.used,
      avoid: this.#avoid,
      never: row.never,
    };
    const token = sample(shortlist, constraints, this.#style, this.#random);
    const text = this.#tokenizer.decode([token]);
    row.line.push(token);
    if (/[A-Za-z]{3}/.test(text)) row.used.add(token);
    const broken = text.includes("\n");
    const over =
      broken ||
      (row.line.length >= LONG_LINE && /[.!?]$/.test(text)) ||
      row.line.length >= LONGEST_LINE;
    if (!over) {
      row.pending.push(token);
      return [];
    }

    const { speaker, opening = "" } = row.scene.turns[row.turn];
    const said = tidy(opening + this.#tokenizer.decode(row.line));
    const lines = [{ scene: row.scene.id, turn: row.turn, speaker, text: said }];
    row.line = [];
    row.turn++;
    // Without room for another speaker and their line, the scene stops here.
    if (row.pos + LONGEST_LINE + 32 > prefix + own) row.turn = row.scene.turns.length;
    if (row.turn < row.scene.turns.length) {
      if (!broken) row.pending.push(token);
      row.pending.push(...this.#tokenizer.encode("\n"));
      lines.push(...this.#cue(row));
    }
    return lines;
  }
}
