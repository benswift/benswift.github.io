// Shapes what a voice says into a clip the party can place in time: silence
// trimmed, loudness evened out, and every word timed. Pure functions only.

import { FRAME, SAMPLE_RATE, type Utterance } from "./engine";

export interface Word {
  text: string;
  // Seconds from the start of the clip.
  start: number;
  end: number;
  // Against the level of the whole clip, in decibels.
  loudness: number;
}

export interface Speech {
  samples: Float32Array<ArrayBuffer>;
  words: Word[];
}

export interface Sentence extends Utterance {
  text: string;
  phonemes: string;
}

/** The level every clip is brought to, as the RMS of the frames with speech in. */
export const SPEECH_RMS = 0.1;
export const FRAME_SECONDS = FRAME / SAMPLE_RATE;

// Between sentences, and how much of a sentence's own silence to keep.
const PAUSE_FRAMES = 18;
const LEAD_FRAMES = 2;
const TAIL_FRAMES = 5;
const FADE_SAMPLES = 240;

// Letters that are not just a plain one with a mark on it.
const LETTERS: Record<string, string> = {
  ß: "ss",
  Æ: "Ae",
  æ: "ae",
  Œ: "Oe",
  œ: "oe",
  Ø: "O",
  ø: "o",
  Ł: "L",
  ł: "l",
  Đ: "D",
  đ: "d",
  Ð: "D",
  ð: "d",
  Þ: "Th",
  þ: "th",
  ı: "i",
};

/** The text in the letters the voices know, which are English ones. */
export function plainLetters(text: string): string {
  return text
    .normalize("NFD")
    .replaceAll(/\p{M}/gu, "")
    .replaceAll(/[ßÆæŒœØøŁłĐđÐðÞþı]/g, (letter) => LETTERS[letter]);
}

const ABBREVIATION = /(?:^|\s)(?:Mr|Mrs|Ms|Dr|St|Prof|[A-Z])\.$/;

export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  for (const piece of text.trim().split(/(?<=[.!?…])\s+(?=[A-Z"“(\d])/)) {
    if (sentences.length > 0 && ABBREVIATION.test(sentences.at(-1)!)) {
      sentences.push(`${sentences.pop()} ${piece}`);
    } else {
      sentences.push(piece);
    }
  }
  return sentences.filter(Boolean);
}

/** Each frame's root mean square. */
export function loudness(samples: Float32Array): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: Math.ceil(samples.length / FRAME) }, (_, i) => {
    const frame = samples.subarray(i * FRAME, (i + 1) * FRAME);
    return Math.sqrt(frame.reduce((sum, v) => sum + v * v, 0) / FRAME);
  });
}

/** The RMS over the frames within 30 dB of the loudest. */
export function speechLevel(frames: Float32Array): number {
  const loudest = frames.reduce((a, b) => Math.max(a, b), 0);
  const spoken = frames.filter((v) => v > loudest * 0.03);
  return spoken.length === 0 ? 0 : Math.sqrt(spoken.reduce((s, v) => s + v * v, 0) / spoken.length);
}

interface Span {
  text: string;
  start: number;
  end: number;
}

/**
 * When each word of a sentence is said, in frames. The first and last
 * durations are the silence around it, and the phonemes between have a space
 * wherever the words do. A number is several spoken words but one written one,
 * so if the two don't line up the words share out the time by length.
 */
export function timeWords({ text, phonemes, durations }: Omit<Sentence, "samples">): Span[] {
  const written = text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  const spans: { start: number; end: number }[] = [];
  let at = durations[0] ?? 0;
  let open: { start: number; end: number } | undefined;
  for (const [i, char] of phonemes.split("").entries()) {
    const length = durations[i + 1] ?? 0;
    const spoken = /[\p{L}ˈˌ]/u.test(char);
    if (char === " ") open = undefined;
    else if (spoken) {
      if (!open) spans.push((open = { start: at, end: at }));
      open.end = at + length;
    }
    at += length;
  }
  if (spans.length === written.length)
    return spans.map((span, i) => ({ text: written[i], ...span }));

  const start = spans[0]?.start ?? durations[0] ?? 0;
  const end = spans.at(-1)?.end ?? at;
  const letters = written.reduce((sum, word) => sum + word.length + 1, 0);
  const place = (n: number) => start + ((end - start) * n) / letters;
  let seen = 0;
  return written.map((word) => {
    const from = seen;
    seen += word.length + 1;
    return { text: word, start: place(from), end: place(seen) };
  });
}

/** Joins sentences into one clip, as somebody would say them in one breath. */
export function join(sentences: readonly Sentence[]): Speech {
  const spans: Span[] = [];
  const parts: { samples: Float32Array; at: number }[] = [];
  let frames = 0;
  for (const [i, sentence] of sentences.entries()) {
    const { samples, durations } = sentence;
    const total = Math.ceil(samples.length / FRAME);
    const from = Math.max(0, (durations[0] ?? 0) - LEAD_FRAMES);
    const to = Math.min(total, total - (durations.at(-1) ?? 0) + TAIL_FRAMES);
    if (i > 0) frames += PAUSE_FRAMES;
    const offset = frames - from;
    for (const { text, start, end } of timeWords(sentence)) {
      spans.push({ text, start: start + offset, end: end + offset });
    }
    parts.push({ samples: samples.subarray(from * FRAME, to * FRAME), at: frames * FRAME });
    frames += to - from;
  }

  const samples = new Float32Array(frames * FRAME);
  for (const { samples: part, at } of parts) {
    samples.set(part, at);
    const fade = Math.min(FADE_SAMPLES, part.length);
    for (let i = 0; i < fade; i++) {
      samples[at + i] *= i / fade;
      samples[at + part.length - 1 - i] *= i / fade;
    }
  }
  const frameLevels = loudness(samples);
  const level = speechLevel(frameLevels);
  if (level > 0) for (let i = 0; i < samples.length; i++) samples[i] *= SPEECH_RMS / level;
  const words = spans.map(({ text, start, end }) => ({
    text,
    start: start * FRAME_SECONDS,
    end: end * FRAME_SECONDS,
    loudness: loudnessBetween(frameLevels, start, end, level),
  }));
  return { samples, words };
}

/** How loud a run of frames is against the whole clip, kept to a sane range. */
function loudnessBetween(frames: Float32Array, start: number, end: number, level: number): number {
  const run = frames.subarray(Math.round(start), Math.max(Math.round(start) + 1, Math.round(end)));
  if (run.length === 0 || level === 0) return 0;
  const rms = Math.sqrt(run.reduce((sum, v) => sum + v * v, 0) / run.length);
  return Math.min(6, Math.max(-12, 20 * Math.log10(rms / level + 1e-6)));
}
