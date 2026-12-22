// What somebody has said lately, as rings of words spreading out from them.
// Pure state, no drawing.
//
// The rings are kept as a strip of cells, the newest at the speaker's mouth.
// Each word takes up as many cells as it has letters and one for the space
// after it, however long it takes to say, so it always fits its ring whole.

/** How far out the rings are kept, in cells. */
export const REACH = 192;
/** How fast silence spreads, in cells a second: about the pace of the words. */
export const QUIET_PACE = 15;

export interface RippleWord {
  text: string;
  // Against the speaker's usual loudness, in decibels.
  loudness: number;
  // How much further than its loudness it carries, in decibels: a lot for the
  // visitor's name, a little for a rumour.
  carry: number;
  // If it's not to be in the speaker's own ink.
  ink?: number;
}

export class Ripples {
  // Cells since the start. The cell at distance r from the speaker shows
  // what was at the head r cells ago.
  #head = 0;
  // The word in each cell, as a place in #words, or -1 for silence.
  readonly #strip = new Int32Array(REACH).fill(-1);
  readonly #words: RippleWord[] = Array.from({ length: REACH });
  #count = 0;
  #current: { id: number; from: number; cells: number } | undefined;

  get head(): number {
    return this.#head;
  }

  /** The word `distance` cells out, and which one it is. */
  at(distance: number): number {
    const cell = Math.floor(this.#head - distance);
    if (distance < 0 || distance >= REACH - 1 || cell < 0) return -1;
    return this.#strip[cell % REACH];
  }

  word(id: number): RippleWord {
    return this.#words[id % REACH];
  }

  #advance(to: number, id: number) {
    for (let cell = Math.floor(this.#head) + 1; cell <= Math.floor(to); cell++) {
      this.#strip[cell % REACH] = id;
    }
    this.#head = Math.max(this.#head, to);
  }

  /** Starts a word, first finishing the one before. */
  begin(word: RippleWord): void {
    this.finish();
    const id = this.#count++;
    this.#words[id % REACH] = word;
    this.#current = { id, from: this.#head, cells: word.text.length + 1 };
  }

  /** `share` of the current word has been said, from 0 to 1. */
  say(share: number): void {
    if (!this.#current) return;
    const { id, from, cells } = this.#current;
    this.#advance(from + cells * Math.min(1, share), id);
  }

  finish(): void {
    this.say(1);
    this.#current = undefined;
  }

  /** Nothing is being said, for this many seconds. */
  rest(seconds: number): void {
    this.finish();
    this.#advance(this.#head + seconds * QUIET_PACE, -1);
  }
}
