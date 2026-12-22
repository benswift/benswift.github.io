// The record that's on in the corner: a small jazz trio that has never
// existed, playing thirty-two bars it makes up beforehand. Rendered once, then
// played as a loop through the needle of a cheap record player.

type Random = () => number;

const SWING = 0.64;
const BARS = 32;

// Chords as semitones above the key and the shape above that: the third,
// seventh and colour notes the piano plays.
const SHAPES = {
  major: [4, 11, 14, 19],
  minor: [3, 10, 14, 17],
  seventh: [4, 10, 14, 21],
  diminished: [3, 6, 9, 14],
} as const;

export interface Chord {
  root: number;
  shape: keyof typeof SHAPES;
}

export interface Note {
  // In beats from the start.
  beat: number;
  beats: number;
  // A MIDI pitch.
  pitch: number;
  // From 0 to 1.
  weight: number;
}

const chord = (root: number, shape: Chord["shape"]): Chord => ({ root, shape });

// Two chords to a bar.
const VERSE: readonly Chord[] = [
  [chord(0, "major"), chord(9, "seventh")],
  [chord(2, "minor"), chord(7, "seventh")],
  [chord(4, "minor"), chord(9, "seventh")],
  [chord(2, "minor"), chord(7, "seventh")],
  [chord(0, "seventh"), chord(0, "seventh")],
  [chord(5, "major"), chord(6, "diminished")],
  [chord(4, "minor"), chord(9, "seventh")],
  [chord(2, "minor"), chord(7, "seventh")],
].flat();
const BRIDGE: readonly Chord[] = [4, 4, 9, 9, 2, 2, 7, 7].flatMap((root) => [
  chord(root, "seventh"),
  chord(root, "seventh"),
]);

/** Verse, verse, bridge, verse. */
export const CHANGES: readonly Chord[] = [...VERSE, ...VERSE, ...BRIDGE, ...VERSE];

/** An offbeat, as late as this band plays it. */
const swung = (beat: number) => (beat % 1 === 0 ? beat : Math.floor(beat) + SWING);

const nearest = (pitch: number, target: number) => {
  const shift = (((pitch - target) % 12) + 12) % 12;
  return target + (shift > 6 ? shift - 12 : shift);
};

/** A note on every beat, always on its way to the next root. */
export function walkingBass(key: number, random: Random): Note[] {
  let last = 38;
  return CHANGES.flatMap(({ root, shape }, i) => {
    const next = CHANGES[(i + 1) % CHANGES.length];
    const first = nearest(key + root, Math.min(48, Math.max(33, last)));
    const goal = nearest(key + next.root, first);
    const step = random() < 0.5 ? goal + 1 : goal - 1;
    const middle = random() < 0.35 ? first + SHAPES[shape][0] : step;
    last = first;
    return [first, middle].map((pitch, k) => ({
      beat: i * 2 + k,
      beats: 0.95,
      pitch: pitch > 52 ? pitch - 12 : pitch,
      weight: 0.8 + 0.2 * random(),
    }));
  });
}

const COMPING: readonly (readonly number[])[] = [[0, 1.5], [0.5], [1.5], [0, 0.5], [], [1]];

/** Chords, dropped in around the beat. */
export function comping(key: number, random: Random): Note[] {
  return CHANGES.flatMap(({ root, shape }, i) => {
    const hits = COMPING[Math.floor(random() * COMPING.length)];
    return hits.flatMap((hit) =>
      SHAPES[shape].map((interval) => ({
        beat: swung(i * 2 + hit),
        beats: random() < 0.6 ? 0.4 : 1.2,
        pitch: nearest(key + root + interval, 62),
        weight: 0.45 + 0.25 * random(),
      })),
    );
  });
}

/** A tune, more or less: short phrases that land on the chords, and rests. */
export function melody(key: number, random: Random): Note[] {
  const notes: Note[] = [];
  let pitch = 74;
  for (let bar = 0; bar < BARS; bar += 2) {
    // The first half of each pair of bars, with room to breathe after it.
    const length = 3 + Math.floor(random() * 6);
    let beat = bar * 4 + (random() < 0.5 ? 0 : 0.5);
    for (let i = 0; i < length; i++) {
      const { root, shape } = CHANGES[Math.min(CHANGES.length - 1, Math.floor(beat / 2))];
      const onBeat = beat % 1 === 0;
      const tones = [0, ...SHAPES[shape]].map((interval) => nearest(key + root + interval, pitch));
      const target = tones[Math.floor(random() * tones.length)];
      const move = random() < 0.5 ? 1 : -1;
      pitch = onBeat || random() < 0.4 ? target : pitch + move;
      if (pitch > 84) pitch -= 12;
      if (pitch < 65) pitch += 12;
      const long = i === length - 1;
      notes.push({
        beat: swung(beat),
        beats: long ? 1.6 : 0.5,
        pitch,
        weight: (onBeat ? 0.7 : 0.5) + 0.25 * random(),
      });
      beat += long ? 2 : random() < 0.75 ? 0.5 : 1;
    }
  }
  return notes;
}

const toHertz = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12);

// The needle loses everything this would miss.
const RATE = 22050;

/** The whole thing as one mono buffer that loops without a join. */
export async function recordBand(random: Random): Promise<AudioBuffer> {
  const rate = RATE;
  const key = Math.floor(random() * 12);
  const beat = 60 / (118 + 26 * random());
  const length = BARS * 4 * beat;
  const tail = 1.5;
  const context = new OfflineAudioContext(1, Math.ceil((length + tail) * rate), rate);

  // The needle: no bass to speak of, not much treble, and a little grit.
  const mix = new GainNode(context, { gain: 0.5 });
  const curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh(((i - 128) / 128) * 1.6));
  mix
    .connect(new BiquadFilterNode(context, { type: "highpass", frequency: 130 }))
    .connect(new BiquadFilterNode(context, { type: "lowpass", frequency: 4200, Q: 0.4 }))
    .connect(new WaveShaperNode(context, { curve }))
    .connect(new GainNode(context, { gain: 0.34 }))
    .connect(context.destination);

  /** A gain that jumps to `level` and dies away over `decay` seconds. */
  const pluck = (at: number, level: number, decay: number, hold: number) => {
    const gain = new GainNode(context, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + 0.006);
    gain.gain.setTargetAtTime(0, at + 0.006, decay);
    gain.gain.setTargetAtTime(0, at + hold, 0.05);
    gain.connect(mix);
    return gain;
  };
  const tone = (
    frequency: number,
    at: number,
    until: number,
    to: AudioNode,
    type: OscillatorType = "sine",
  ) => {
    const oscillator = new OscillatorNode(context, { type, frequency });
    oscillator.connect(to);
    oscillator.start(at);
    oscillator.stop(until);
    return oscillator;
  };

  for (const note of walkingBass(key, random)) {
    const at = note.beat * beat;
    const hold = note.beats * beat;
    const gain = pluck(at, 0.55 * note.weight, 0.3, hold);
    const filter = new BiquadFilterNode(context, { type: "lowpass", frequency: 900 });
    filter.frequency.setTargetAtTime(260, at, 0.09);
    filter.connect(gain);
    tone(toHertz(note.pitch), at, at + hold + 0.3, filter, "triangle");
  }

  // An electric piano: a sine whose brightness fades faster than it does.
  const keys = (note: Note, level: number, decay: number, shine: number) => {
    const at = note.beat * beat + 0.012 * random();
    const hold = note.beats * beat;
    const until = at + hold + 0.4;
    const frequency = toHertz(note.pitch);
    const carrier = tone(frequency, at, until, pluck(at, level * note.weight, decay, hold));
    const brightness = new GainNode(context, { gain: 0 });
    brightness.gain.setValueAtTime(frequency * shine * note.weight, at);
    brightness.gain.setTargetAtTime(frequency * 0.15, at, 0.16);
    brightness.connect(carrier.frequency);
    tone(frequency, at, until, brightness);
  };
  for (const note of comping(key, random)) keys(note, 0.13, 0.5, 1.1);
  for (const note of melody(key, random)) keys(note, 0.3, 0.7, 2);

  const hiss = new AudioBuffer({ length: rate, sampleRate: rate });
  hiss.copyToChannel(
    Float32Array.from({ length: rate }, () => random() * 2 - 1),
    0,
  );
  const cymbal = (at: number, level: number, decay: number, frequency: number) => {
    const source = new AudioBufferSourceNode(context, { buffer: hiss });
    const filter = new BiquadFilterNode(context, { type: "highpass", frequency });
    source.connect(filter).connect(pluck(at, level, decay, decay * 5));
    source.start(at, random() * 0.5, decay * 6);
  };
  for (let count = 0; count < BARS * 4; count++) {
    const at = count * beat;
    cymbal(at, 0.1 + 0.03 * random(), 0.11, 5200);
    if (count % 2 === 1) {
      cymbal(at, 0.12, 0.025, 7000);
      cymbal(at + SWING * beat, 0.07 + 0.03 * random(), 0.09, 5200);
    }
    if (random() < 0.12) cymbal(at + SWING * beat, 0.09, 0.05, 1800);
  }

  const rendered = (await context.startRendering()).getChannelData(0);
  const loop = new AudioBuffer({ length: Math.round(length * rate), sampleRate: rate });
  const samples = loop.getChannelData(0);
  samples.set(rendered.subarray(0, samples.length));
  // What rings on past the end belongs under the beginning.
  for (let i = samples.length; i < rendered.length; i++) samples[i - samples.length] += rendered[i];
  for (let i = 0; i < samples.length; i++) {
    samples[i] += (random() - 0.5) * 0.0022;
    if (random() < 4 / rate) samples[i] += (random() - 0.5) * 0.05;
  }
  return loop;
}
