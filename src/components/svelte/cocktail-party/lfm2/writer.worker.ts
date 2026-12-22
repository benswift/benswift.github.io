// Runs the language model off the main thread. It writes only while the party
// is owed something to say, so the GPU is idle for most of the night.

import { download } from "../download";
import { BLAND, OFF_LIMITS, PREFIX } from "../talk";
import { requestDevice } from "./device";
import { Lfm2, type Manifest } from "./model";
import {
  type FromWriter,
  MANIFEST_URL,
  TOKENIZER_URL,
  type ToWriter,
  WEIGHTS_FROM,
  WEIGHTS_URL,
} from "./source";
import { makeTokenizer, type TokenizerJson } from "./tokenizer";
import { Writer } from "./writer";

// Tokens of its own that each scene has after the shared prompt.
const ROW_TOKENS = 448;
const REPORT_BYTES = 1_000_000;

const post = (message: FromWriter) => self.postMessage(message, {});

let writer: Writer | undefined;
let failed = false;

function fail(error: unknown): void {
  if (failed) return;
  failed = true;
  writer = undefined;
  post({ type: "failed", message: error instanceof Error ? error.message : String(error) });
}

async function readJson<T>(url: string): Promise<T> {
  const read: T = await new Response(await download(url)).json();
  return read;
}

async function open(rows: number): Promise<void> {
  const device = await requestDevice();
  if (!device) throw new Error("this browser has no graphics card to run it on");
  device.addEventListener("uncapturederror", ({ error }) => fail(error));
  void device.lost.then(({ reason, message }) => {
    if (reason !== "destroyed") fail(new Error(message || "The graphics card went away"));
  });

  const [manifest, vocabulary, weights] = await Promise.all([
    readJson<Manifest>(MANIFEST_URL),
    readJson<TokenizerJson>(TOKENIZER_URL),
    download(WEIGHTS_URL, WEIGHTS_FROM),
  ]);
  const tokenizer = makeTokenizer(vocabulary);
  const prefix = tokenizer.encode(PREFIX);
  let unreported = 0;
  const model = await Lfm2.load(
    device,
    manifest,
    { from: WEIGHTS_FROM, stream: weights },
    { rows, prefix: prefix.length, own: ROW_TOKENS },
    (count) => {
      unreported += count;
      if (unreported < REPORT_BYTES) return;
      post({ type: "bytes", count: unreported });
      unreported = 0;
    },
  );
  await model.readPrefix(prefix);
  if (failed) return;
  writer = new Writer(model, tokenizer, { avoid: BLAND, never: OFF_LIMITS });
  post({ type: "ready" });
}

let running = false;

async function run(): Promise<void> {
  if (running) return;
  running = true;
  try {
    for (let pass = 0; ; pass++) {
      if (!writer?.busy) break;
      const started = performance.now();
      const { lines, done } = await writer.step();
      const took = performance.now() - started;
      if (lines.length > 0 || done.length > 0) post({ type: "wrote", lines, done });
      if (pass % 16 === 0) post({ type: "pace", scenes: writer.scenes, took });
      // On a slow GPU, let the page draw between passes.
      if (took > 24) await new Promise((resolve) => setTimeout(resolve, took / 3));
    }
  } catch (error) {
    fail(error);
  } finally {
    running = false;
  }
}

self.addEventListener("message", ({ data }: MessageEvent<ToWriter>) => {
  if (data.type === "open") {
    open(data.rows).catch(fail);
  } else if (data.type === "add") {
    writer?.add(data.scene);
    void run();
  } else {
    writer?.drop(data.id);
  }
});
