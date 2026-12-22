// Where the language model comes from, and the messages that pass between the
// page and the worker that runs it.
//
// LFM2.5-350M is Liquid AI's (LFM Open License v1.0), in borkiss's 4-bit
// quantisation.

import type { Line, Scene } from "./writer";

const REVISION = "df7c49629236506dff9d17b2dc3aada2f157afb0";
const HOME = `https://huggingface.co/borkiss/lfm2-350m-webgpu/resolve/${REVISION}`;

export const WEIGHTS_URL = `${HOME}/web/weights25/lfm2-350m.q4.bin`;
export const WEIGHTS_BYTES = 268698624;
export const MANIFEST_URL = `${HOME}/web/weights25/manifest.q4.json`;
export const TOKENIZER_URL = `${HOME}/model25/tokenizer.json`;

export type ToWriter =
  // `rows` is how many scenes it can write at once.
  { type: "open"; rows: number } | { type: "add"; scene: Scene } | { type: "drop"; id: number };

export type FromWriter =
  | { type: "bytes"; count: number }
  | { type: "ready" }
  | { type: "wrote"; lines: Line[]; done: number[] }
  // How it's going: scenes under way, and milliseconds for a pass over them.
  | { type: "pace"; scenes: number; took: number }
  | { type: "failed"; message: string };
