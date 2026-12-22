// One circle's conversation: lines that have been written, clips that have
// been voiced, and whoever has the floor.

import type { Place } from "./acoustics";
import type { Person } from "./floor";
import type { Speech } from "./voices/speech";

export interface PlannedLine {
  speaker: Person;
  text: string;
  // For the line that passes the rumour on: which telling it's based on, and
  // how the sentence was started for them.
  passesOn?: { telling: number; confidence: string };
}

export interface Clip {
  line: PlannedLine;
  speech: Speech;
}

/** A sound under way, wherever it's coming from. */
export interface Playing {
  move: (place: Place) => void;
  /** Fades it out from `at`, and stops it. */
  hush: (at: number, seconds: number) => void;
}

/** A line being said. Times are on the audio clock. */
export interface Talk extends Clip {
  at: number;
  end: number;
  rate: number;
  playing: Playing;
  // Words begun so far, for the picture and the captions.
  begun: number;
  // Which caption it's in, if the visitor has caught any of it.
  caption?: number;
}

export type Topic = "small talk" | "gossip" | "rumour";

export interface Chat {
  topic: Topic;
  lines: PlannedLine[];
  clips: Clip[];
  // Lines being turned into clips.
  voicing: number;
  // The scene the language model is writing for them, and since when.
  scene: number | undefined;
  asked: number;
  talk: Talk | undefined;
  // When the next person can start.
  free: number;
  // Goes up when the subject is dropped, so that late clips are too.
  round: number;
  // Somebody who has just joined, and gets the next word.
  opener: Person | undefined;
}

export const makeChat = (): Chat => ({
  topic: "small talk",
  lines: [],
  clips: [],
  voicing: 0,
  scene: undefined,
  asked: 0,
  talk: undefined,
  free: 0,
  round: 0,
  opener: undefined,
});

/** Drops the subject. Whoever is talking can finish. */
export function dropSubject(chat: Chat): void {
  Object.assign(chat, {
    topic: "small talk",
    lines: [],
    clips: [],
    voicing: 0,
    scene: undefined,
    round: chat.round + 1,
    opener: undefined,
  } satisfies Partial<Chat>);
}

/**
 * How long until the next person speaks. In conversation it's about a fifth
 * of a second, so replies are on their way before the question has finished,
 * and quite often they start early.
 */
export function turnGap(text: string, random: () => number): number {
  // Two uniform numbers make a rough bell curve.
  const spread = (random() + random() - 1) * 0.42;
  const base = text.endsWith("?") ? 0.12 : 0.24;
  return Math.max(-0.3, base + spread);
}

const plain = (text: string) => text.replaceAll(/[^\p{L}\p{N}]/gu, "");

/** Whether a word is somebody's name. Will isn't mentioned by "will". */
export function mentions(word: string, name: string): boolean {
  if (!name) return false;
  return name.split(" ").some((part) => {
    const target = plain(part);
    const said = plain(word.replace(/['’]s$/, ""));
    return target !== "" && said === target;
  });
}
