// The room as you hear it. Every line is a source at a place in it, heard with
// a head's shadow and delay (HRTF), and its echo comes from everywhere at once,
// so somebody across the room is mostly echo.

import { echo, type Place, QUIET_VOICE, toGain } from "./acoustics";
import type { Playing } from "./chat";
import { recordBand } from "./band";
import { clink, door, pour, tap } from "./foley";
import type { Ear, Effect, SayOptions } from "./party";
import type { Speech } from "./voices/speech";

const SAMPLE_RATE = 24000;
// Clips are mastered to this level at a metre.
const CLIP_LEVEL = 60;
// How far the ear turns the world down as it gets louder, and the level it
// leaves alone.
const EAR_COMPRESSION = 0.72;
const COMFORTABLE = 56;
// The echo's level against a voice at a metre. A real room's would be 5 dB
// louder, but a real listener has their own two ears to sort it out with.
const ECHO_DB = -10;
// What leaning in does to everything else.
const IGNORED_DB = -13;
const ATTENDED_DB = 3;
const MUFFLED_HZ = 850;
const OPEN_HZ = 18000;
const BEHIND_DOOR_HZ = 320;
// Nobody listens to everything equally, even when they aren't trying.
const IDLE_ATTENTION = 0.22;

// Straight through up to 0.7, then bending over to stay under 1.
const ROUNDED = Float32Array.from({ length: 1025 }, (_, i) => {
  const x = (i - 512) / 512;
  const over = Math.max(0, Math.abs(x) - 0.7);
  return Math.sign(x) * (Math.min(0.7, Math.abs(x)) + 0.28 * Math.tanh(over / 0.28));
});

declare global {
  interface Navigator {
    // Only Safari has this.
    readonly audioSession?: { type: string };
  }
}

// Parties that can still be heard: one can be fading out as the next begins.
let playing = 0;

/** An iPhone with its ringer off is silent unless the page is for playing sound. */
function countPlaying(change: 1 | -1): void {
  playing += change;
  const { audioSession } = navigator;
  if (audioSession) audioSession.type = playing > 0 ? "playback" : "auto";
}

interface CircleBus {
  input: GainNode;
  filter: BiquadFilterNode;
  used: number;
}

/** Sets a panner's or the listener's position, smoothly where that's possible. */
function place(
  node: PannerNode | AudioListener,
  { x, y }: Place,
  now: number,
  seconds = 0.06,
): void {
  // Older Firefox has no parameters to ease.
  if (!node.positionX) {
    node.setPosition(x, 0, y);
    return;
  }
  node.positionX.setTargetAtTime(x, now, seconds);
  node.positionZ.setTargetAtTime(y, now, seconds);
}

export class PartySound {
  readonly context: AudioContext;
  readonly #direct: GainNode;
  readonly #echo: GainNode;
  readonly #echoReturn: GainNode;
  readonly #music: GainNode;
  readonly #ear: GainNode;
  // The front door, for when you're on the wrong side of it.
  readonly #wall: BiquadFilterNode;
  readonly #circles = new Map<number, CircleBus>();
  readonly #effects: Record<Effect, AudioBuffer[]>;
  #here: Place = { x: 0, y: 0 };
  #band: AudioBufferSourceNode | undefined;
  // Goes up when the music is turned on or off, so that a record nobody wants
  // any more isn't played.
  #requests = 0;

  /** Made in answer to a click, or the browser keeps it silent. */
  constructor() {
    countPlaying(1);
    const context = new AudioContext({ latencyHint: "playback" });
    this.context = context;

    const limiter = new DynamicsCompressorNode(context, {
      threshold: -12,
      knee: 8,
      ratio: 12,
      attack: 0.002,
      release: 0.2,
    });
    // Whatever gets past the limiter is rounded off, never clipped.
    limiter.connect(new WaveShaperNode(context, { curve: ROUNDED })).connect(context.destination);
    this.#wall = new BiquadFilterNode(context, { type: "lowpass", frequency: OPEN_HZ });
    this.#wall.connect(limiter);
    this.#ear = new GainNode(context, { gain: 0 });
    this.#ear.connect(this.#wall);
    this.#direct = new GainNode(context);
    this.#direct.connect(this.#ear);

    this.#echo = new GainNode(context, { gain: toGain(ECHO_DB) });
    const [left, right] = echo(context.sampleRate, Math.random);
    const response = new AudioBuffer({
      length: left.length,
      numberOfChannels: 2,
      sampleRate: context.sampleRate,
    });
    response.getChannelData(0).set(left);
    response.getChannelData(1).set(right);
    const convolver = new ConvolverNode(context, { buffer: response, disableNormalization: true });
    this.#echoReturn = new GainNode(context);
    this.#echo.connect(convolver).connect(this.#echoReturn).connect(this.#ear);
    this.#music = new GainNode(context);
    this.#music.connect(this.#ear);

    const takes = (count: number, make: (rate: number) => Float32Array) =>
      Array.from({ length: count }, () => this.#buffer(make(context.sampleRate)));
    this.#effects = {
      tap: takes(2, tap),
      clink: takes(5, clink),
      pour: takes(2, pour),
      door: takes(1, door),
    };
  }

  #buffer(samples: Float32Array): AudioBuffer {
    const buffer = new AudioBuffer({
      length: samples.length,
      sampleRate: this.context.sampleRate,
    });
    buffer.getChannelData(0).set(samples);
    return buffer;
  }

  now(): number {
    return this.context.currentTime;
  }

  #circle(id: number): CircleBus {
    const now = this.now();
    let bus = this.#circles.get(id);
    if (!bus) {
      const input = new GainNode(this.context);
      const filter = new BiquadFilterNode(this.context, { type: "lowpass", frequency: OPEN_HZ });
      input.connect(filter).connect(this.#direct);
      bus = { input, filter, used: now };
      this.#circles.set(id, bus);
      // Circles come and go all night.
      for (const [old, { input: node, used }] of this.#circles) {
        if (now - used < 60) continue;
        node.disconnect();
        this.#circles.delete(old);
      }
    }
    bus.used = now;
    return bus;
  }

  #panner({ x, y }: Place): PannerNode {
    return new PannerNode(this.context, {
      panningModel: "HRTF",
      distanceModel: "inverse",
      refDistance: 1,
      rolloffFactor: 1.2,
      positionX: x,
      positionZ: y,
    });
  }

  say(speech: Speech, { at, rate, level, place: from, circle, lifts }: SayOptions): Playing {
    const { context } = this;
    const buffer = new AudioBuffer({ length: speech.samples.length, sampleRate: SAMPLE_RATE });
    buffer.copyToChannel(speech.samples, 0);
    const source = new AudioBufferSourceNode(context, { buffer, playbackRate: rate });
    const voice = new GainNode(context, { gain: toGain(level - CLIP_LEVEL) });
    // A raised voice is brighter as well as louder.
    const effort = new BiquadFilterNode(context, {
      type: "highshelf",
      frequency: 1800,
      gain: Math.min(8, (level - QUIET_VOICE) * 0.35),
    });
    const panner = this.#panner(from);
    source.connect(effort).connect(voice);
    voice.connect(panner).connect(circle === undefined ? this.#direct : this.#circle(circle).input);
    voice.connect(this.#echo);
    // Your own name comes out of the noise at you.
    for (const { start, end } of lifts) {
      const lifted = toGain(level - CLIP_LEVEL + 7);
      voice.gain.setTargetAtTime(lifted, at + start / rate - 0.04, 0.02);
      voice.gain.setTargetAtTime(toGain(level - CLIP_LEVEL), at + end / rate + 0.02, 0.06);
    }
    source.start(at);
    source.addEventListener("ended", () => {
      voice.disconnect();
      panner.disconnect();
    });
    return {
      move: (to) => place(panner, to, this.now()),
      hush: (when, seconds) => {
        const start = Math.max(when, this.now());
        voice.gain.cancelScheduledValues(start);
        voice.gain.setTargetAtTime(0, start, seconds / 4);
        source.stop(start + seconds);
      },
    };
  }

  effect(effect: Effect, from: Place, at: number): void {
    const takes = this.#effects[effect];
    const source = new AudioBufferSourceNode(this.context, {
      buffer: takes[Math.floor(Math.random() * takes.length)],
      // No two glasses are the same.
      playbackRate: effect === "tap" ? 1 : 0.9 + 0.25 * Math.random(),
    });
    const panner = this.#panner(from);
    source.connect(panner).connect(this.#direct);
    source.connect(this.#echo);
    source.start(Math.max(at, this.now()));
    source.addEventListener("ended", () => panner.disconnect());
  }

  listen({ place: here, focus, circle, level }: Ear): void {
    const now = this.now();
    this.#here = here;
    place(this.context.listener, here, now, 0.08);
    // The ear turns down quickly and takes its time coming back.
    const gain = toGain((COMFORTABLE - level) * EAR_COMPRESSION);
    const seconds = gain < this.#ear.gain.value ? 0.25 : 1.1;
    this.#ear.gain.setTargetAtTime(gain, now, seconds);
    const attention = circle === undefined ? 0 : IDLE_ATTENTION + (1 - IDLE_ATTENTION) * focus;
    for (const [id, { input, filter }] of this.#circles) {
      const attended = id === circle;
      const db = attention * (attended ? ATTENDED_DB : IGNORED_DB);
      input.gain.setTargetAtTime(toGain(db), now, 0.08);
      const cutoff = attended ? OPEN_HZ : OPEN_HZ * (MUFFLED_HZ / OPEN_HZ) ** attention;
      filter.frequency.setTargetAtTime(cutoff, now, 0.08);
    }
    this.#echoReturn.gain.setTargetAtTime(toGain(-9 * focus), now, 0.1);
    this.#music.gain.setTargetAtTime(toGain(-9 * focus), now, 0.1);
  }

  /** Puts a record on, over by `at`. A different one every time. */
  async playMusic(at: Place): Promise<void> {
    const request = ++this.#requests;
    const record = await recordBand(Math.random);
    if (request !== this.#requests || this.context.state === "closed") return;
    const source = new AudioBufferSourceNode(this.context, { buffer: record, loop: true });
    const panner = this.#panner(at);
    source.connect(panner).connect(this.#music);
    const room = new GainNode(this.context, { gain: 0.8 });
    source.connect(room).connect(this.#echo);
    source.start();
    this.#band = source;
  }

  stopMusic(): void {
    this.#requests++;
    this.#band?.stop();
    this.#band = undefined;
  }

  /** Closes the door on it. The party carries on without you, for as long as you can hear. */
  async leave(): Promise<void> {
    if (this.context.state === "running") {
      const now = this.now();
      this.effect("door", this.#here, now);
      // The door shuts partway through its clip.
      this.#wall.frequency.setTargetAtTime(BEHIND_DOOR_HZ, now + 0.42, 0.05);
      this.#ear.gain.cancelScheduledValues(now);
      this.#ear.gain.setTargetAtTime(this.#ear.gain.value * 1.6, now + 0.5, 0.3);
      this.#ear.gain.setTargetAtTime(0, now + 1.6, 0.5);
      await new Promise((resolve) => setTimeout(resolve, 3600));
    }
    await this.context.close();
    countPlaying(-1);
  }
}
