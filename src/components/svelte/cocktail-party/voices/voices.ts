// The nine voices (mesm-tts's distillations of Gradium's Phonon voices), and
// the messages that pass between the page and the worker that runs them.

import type { Speech } from "./speech";

const REVISION = "40a3b2aa25ac9f1eea64b7ecb1da39891590820e";

/** Each voice's file size. The first two to load are the first two to speak. */
export const VOICES = {
  maeve: 5753308,
  miles: 5753308,
  bryony: 5753308,
  hugh: 5753308,
  wren: 5753308,
  trevor: 5753308,
  hadley: 5753308,
  edwin: 6914412,
  everly: 5753308,
} as const;

export type VoiceName = keyof typeof VOICES;

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the keys of a const object
export const VOICE_NAMES = Object.keys(VOICES) as VoiceName[];

export const voiceUrl = (name: VoiceName) =>
  `https://huggingface.co/mesmertech/mesm-tts/resolve/${REVISION}/web/voices/${name}.pdn`;

export interface SayRequest {
  type: "say";
  id: number;
  voice: VoiceName;
  text: string;
  // A multiple of the voice's natural rate.
  speed: number;
  // How far its intonation is stretched; 1 is as trained.
  liveliness: number;
}

export type ToVoices = { type: "open"; voices: readonly VoiceName[] } | SayRequest;

export type FromVoices =
  | { type: "bytes"; count: number }
  | { type: "ready"; voice: VoiceName }
  // `took` is how long the speech took to make, in milliseconds.
  | { type: "said"; id: number; speech: Speech; took: number }
  | { type: "unsaid"; id: number }
  | { type: "failed"; message: string }
  // Ten a second, on time even when the page is in a background tab.
  | { type: "tick" };
