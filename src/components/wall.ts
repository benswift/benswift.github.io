// The typed wall's phrase handling, shared by the server render (Wall.astro)
// and the browser typist (wall-typist.ts). Pure functions only.

import { escapeHtml } from "../utils/typed-art/grid";

// Each tone is a `--wall-<n>` custom property in global.css: the section
// inks on the home page, shades of the section's own ink everywhere else.
export const WALL_TONES = [1, 2, 3, 4, 5, 6, 7] as const;

export const WALL_WEIGHTS = [100, 200, 300, 400, 600, 800] as const;

// Key caps and arrows, which Allo draws itself, so they take each phrase's
// weight.
export const WALL_GLYPHS = ["⌘", "⏎", "⇥", "⌫", "⌥", "⇧", "⎋", "␣", "❯", "→", "↗"] as const;

const MAX_PHRASE_LEN = 36;
// A token never breaks across lines, so one longer than this would overflow
// the wall on a phone.
const MAX_TOKEN_LEN = 13;

export interface WallToken {
  text: string;
  // Whether a space separates this token from the one before it.
  space: boolean;
}

export interface WallStyle {
  tone: (typeof WALL_TONES)[number];
  weight: (typeof WALL_WEIGHTS)[number];
  glyph: (typeof WALL_GLYPHS)[number];
}

export interface WallPhrase extends WallStyle {
  tokens: WallToken[];
}

/** Words, split again after hyphens so a compound can wrap there. */
export function tokenise(phrase: string): WallToken[] {
  return phrase.split(" ").flatMap((word) =>
    word
      .split(/(?<=-)(?=.)/)
      .filter(Boolean)
      .map((text, i) => ({ text, space: i === 0 })),
  );
}

/** Normalise whitespace, drop phrases that won't fit, and dedupe ignoring case. */
export function prepPhrases(phrases: readonly string[]): string[] {
  const seen = new Set<string>();
  return phrases
    .map((phrase) => phrase.replaceAll(/\s+/g, " ").trim())
    .filter((phrase) => {
      if (phrase.length < 2 || phrase.length > MAX_PHRASE_LEN) return false;
      if (tokenise(phrase).some((token) => token.text.length > MAX_TOKEN_LEN)) return false;
      const key = phrase.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** A title, split at its colon when it's too long for the wall whole. */
export function titlePhrases(title: string): string[] {
  return title.length > MAX_PHRASE_LEN ? title.split(/:\s+/) : [title];
}

export function hashString(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

/** Seeded PRNG, so a page's server-rendered wall is the same on every build. */
export function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Returns a function that picks each phrase's tone, weight and closing glyph,
 * never repeating the previous phrase's tone or weight.
 */
export function makeStylist(random: () => number): () => WallStyle {
  let lastTone: number | undefined;
  let lastWeight: number | undefined;
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];
  return () => {
    const tone = pick(WALL_TONES.filter((t) => t !== lastTone));
    const weight = pick(WALL_WEIGHTS.filter((w) => w !== lastWeight));
    lastTone = tone;
    lastWeight = weight;
    return { tone, weight, glyph: pick(WALL_GLYPHS) };
  };
}

export function phraseStyle({ tone, weight }: WallStyle): string {
  return `color:var(--wall-${tone});font-weight:${weight}`;
}

const wordHtml = (text: string) => `<span class="wall-word">${escapeHtml(text)}</span>`;

/**
 * The wall's markup, built as a string because its whitespace matters: a
 * space is a line-break opportunity, and hyphenated tokens must touch.
 */
export function wallHtml(phrases: readonly WallPhrase[]): string {
  return phrases
    .map((phrase) => {
      const words = phrase.tokens.map((token) => (token.space ? " " : "") + wordHtml(token.text));
      return `<span class="wall-phrase" style="${phraseStyle(phrase)}">${words.join("").trim()} ${wordHtml(phrase.glyph)}</span>`;
    })
    .join(" ");
}
