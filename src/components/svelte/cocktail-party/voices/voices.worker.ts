// Runs the voices off the main thread: text in, a timed clip of speech out.

import { downloadBytes } from "../download";
import { loadVoice, relaxedSimd, type Voice } from "./engine";
import lexiconUrl from "./mesm-tts/us.plx2?url";
import spellerUrl from "./mesm-tts/plx2_nn.wasm?url";
import plainEngineUrl from "./mesm-tts/pdn.wasm?url";
import fastEngineUrl from "./mesm-tts/pdn-relaxed.wasm?url";
import vocabulary from "./mesm-tts/tokenizer.json";
import { setEspeak } from "./mesm-tts/espeak_chain.mjs";
import { g2p, useFullLexicon } from "./mesm-tts/misaki_lite.mjs";
import { parsePlx2 } from "./mesm-tts/plx2.mjs";
import { join, plainLetters, type Sentence, splitSentences } from "./speech";
import { type FromVoices, type SayRequest, type ToVoices, VOICES, voiceUrl } from "./voices";

const post = (message: FromVoices, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

const phonemeIds: Record<string, number> = vocabulary.model.vocab;
const voices = new Map<string, Voice>();

async function openPhonemizer(): Promise<void> {
  const [lexicon, speller] = await Promise.all(
    [lexiconUrl, spellerUrl].map(async (url) => (await fetch(url)).bytes()),
  );
  useFullLexicon(parsePlx2(lexicon, { wasmBytes: speller }), {
    get: () => undefined,
    has: () => false,
    raw: () => undefined,
  });
  // The lexicon can guess at any word with a vowel in it. What's left ("Pfft")
  // upstream hands to eSpeak NG; here it goes unsaid.
  setEspeak(async () => ({ phonemize: async () => "" }));
}

async function openVoices(names: Extract<ToVoices, { type: "open" }>["voices"]): Promise<void> {
  const [engine] = await Promise.all([
    fetch(relaxedSimd() ? fastEngineUrl : plainEngineUrl)
      .then((response) => response.arrayBuffer())
      .then((bytes) => WebAssembly.compile(bytes)),
    openPhonemizer(),
  ]);
  const queue = [...names];
  // Two at a time, so somebody can start talking while the rest arrive.
  const next = async (): Promise<void> => {
    const name = queue.shift();
    if (!name) return;
    const file = await downloadBytes(voiceUrl(name), VOICES[name], (count) =>
      post({ type: "bytes", count }),
    );
    voices.set(name, await loadVoice(engine, file));
    post({ type: "ready", voice: name });
    await next();
  };
  await Promise.all([next(), next()]);
}

async function say({ id, voice: name, text, speed, liveliness }: SayRequest): Promise<void> {
  const voice = voices.get(name);
  const started = performance.now();
  const sentences: Sentence[] = [];
  for (const sentence of voice ? splitSentences(text) : []) {
    const spoken: string = await g2p(plainLetters(sentence));
    const phonemes = spoken
      .split("")
      .filter((char) => char in phonemeIds)
      .join("");
    if (!/\p{L}/u.test(phonemes)) continue;
    const ids = Int32Array.from([0, ...Array.from(phonemes, (char) => phonemeIds[char]), 0]);
    sentences.push({ text: sentence, phonemes, ...voice!.speak(ids, speed, liveliness) });
  }
  if (sentences.length === 0) {
    post({ type: "unsaid", id });
    return;
  }
  const speech = join(sentences);
  post({ type: "said", id, speech, took: performance.now() - started }, [speech.samples.buffer]);
}

const fail = (error: unknown) =>
  post({ type: "failed", message: error instanceof Error ? error.message : String(error) });

let queue: Promise<void> = Promise.resolve();

self.addEventListener("message", ({ data }: MessageEvent<ToVoices>) => {
  if (data.type === "open") {
    setInterval(post, 100, { type: "tick" } satisfies FromVoices);
    openVoices(data.voices).catch(fail);
  } else {
    queue = queue
      .then(() => say(data))
      .catch((error: unknown) => {
        console.error("Couldn't say", data.text, error);
        post({ type: "unsaid", id: data.id });
      });
  }
});
