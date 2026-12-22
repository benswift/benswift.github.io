// The people behind the party: the workers that write and speak its lines,
// and the sound system. This is the browser's side of the Crew that party.ts
// asks for.

import type { Playing } from "./chat";
import type { Guest } from "./guests";
import type { FromWriter, ToWriter } from "./lfm2/source";
import type { Line, Scene } from "./lfm2/writer";
import type { Crew, Ear, Effect, SayOptions } from "./party";
import type { Place } from "./acoustics";
import { PartySound } from "./sound";
import type { Speech } from "./voices/speech";
import type { FromVoices, ToVoices, VoiceName } from "./voices/voices";

/** What the crew reports back. */
export interface CrewReports {
  // Bytes of the voices, or of the language model, as they arrive.
  voiceBytes: (count: number) => void;
  writerBytes: (count: number) => void;
  voiceReady: (voice: VoiceName) => void;
  writerReady: () => void;
  wrote: (lines: readonly Line[], done: readonly number[]) => void;
  tick: () => void;
  // Seconds of speech made, and the milliseconds it took.
  spoke: (seconds: number, took: number) => void;
  pace: (scenes: number, took: number) => void;
  voicesFailed: (message: string) => void;
  writerFailed: (message: string) => void;
}

export class LiveCrew implements Crew {
  readonly sound = new PartySound();
  writer: Crew["writer"];
  readonly #reports: CrewReports;
  readonly #voices: Worker;
  #writer: Worker | undefined;
  readonly #waiting = new Map<number, (speech: Speech | undefined) => void>();
  #ids = 0;

  /** Call this from a click, or the browser keeps the sound off. */
  constructor(voices: readonly VoiceName[], reports: CrewReports) {
    this.#reports = reports;
    this.#voices = new Worker(new URL("./voices/voices.worker.ts", import.meta.url), {
      type: "module",
    });
    this.#voices.addEventListener("message", ({ data }: MessageEvent<FromVoices>) =>
      this.#hearVoices(data),
    );
    this.#voices.addEventListener("error", ({ message }) => reports.voicesFailed(message));
    this.#tellVoices({ type: "open", voices });
  }

  /** Sends for the language model. */
  hireWriter(rows: number): void {
    const worker = new Worker(new URL("./lfm2/writer.worker.ts", import.meta.url), {
      type: "module",
    });
    this.#writer = worker;
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin to name
    const tell = (message: ToWriter) => worker.postMessage(message);
    const lose = (message: string) => {
      worker.terminate();
      this.#writer = undefined;
      this.writer = undefined;
      this.#reports.writerFailed(message);
    };
    worker.addEventListener("error", ({ message }) => lose(message));
    worker.addEventListener("message", ({ data }: MessageEvent<FromWriter>) => {
      switch (data.type) {
        case "bytes": {
          this.#reports.writerBytes(data.count);
          break;
        }
        case "ready": {
          this.writer = {
            add: (scene: Scene) => tell({ type: "add", scene }),
            drop: (id: number) => tell({ type: "drop", id }),
          };
          this.#reports.writerReady();
          break;
        }
        case "wrote": {
          this.#reports.wrote(data.lines, data.done);
          break;
        }
        case "pace": {
          this.#reports.pace(data.scenes, data.took);
          break;
        }
        case "failed": {
          lose(data.message);
          break;
        }
      }
    });
    tell({ type: "open", rows });
  }

  #tellVoices(message: ToVoices) {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has no origin to name
    this.#voices.postMessage(message);
  }

  #hearVoices(data: FromVoices) {
    switch (data.type) {
      case "bytes": {
        this.#reports.voiceBytes(data.count);
        break;
      }
      case "ready": {
        this.#reports.voiceReady(data.voice);
        break;
      }
      case "said": {
        this.#reports.spoke(data.speech.samples.length / 24000, data.took);
        this.#settle(data.id, data.speech);
        break;
      }
      case "unsaid": {
        this.#settle(data.id, undefined);
        break;
      }
      case "tick": {
        this.#reports.tick();
        break;
      }
      case "failed": {
        this.#reports.voicesFailed(data.message);
        break;
      }
    }
  }

  #settle(id: number, speech: Speech | undefined) {
    this.#waiting.get(id)?.(speech);
    this.#waiting.delete(id);
  }

  now = () => this.sound.now();

  voice = ({ voice, rate, tempo }: Guest, text: string, liveliness: number) =>
    new Promise<Speech | undefined>((resolve) => {
      const id = this.#ids++;
      this.#waiting.set(id, resolve);
      // Playing a clip faster also shortens it, so it's spoken that much slower.
      this.#tellVoices({ type: "say", id, voice, text, speed: tempo / rate, liveliness });
    });

  say = (speech: Speech, options: SayOptions): Playing => this.sound.say(speech, options);

  effect = (effect: Effect, place: Place, at: number) => this.sound.effect(effect, place, at);

  listen = (ear: Ear) => this.sound.listen(ear);

  /** Everybody out. */
  async dismiss(): Promise<void> {
    this.#voices.terminate();
    this.#writer?.terminate();
    this.writer = undefined;
    await this.sound.leave();
  }
}
