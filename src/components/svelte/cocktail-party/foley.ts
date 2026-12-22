// Party noises, worked out from nothing: glasses as a few ringing modes, a
// drink as a lot of small bubbles. Pure functions from a sample rate to a
// mono clip.

type Random = () => number;

const between = (low: number, high: number, random: Random) => low + (high - low) * random();

const seconds = (rate: number, length: number) => new Float32Array(Math.round(rate * length));

/** Fades out the end of a clip, which could still be ringing. */
function fadeOut(out: Float32Array, rate: number, length = 0.15): Float32Array {
  const samples = Math.min(out.length, Math.round(rate * length));
  for (let i = 0; i < samples; i++) out[out.length - 1 - i] *= i / samples;
  return out;
}

/** Adds a sine that starts at once and dies away. */
function ring(
  out: Float32Array,
  rate: number,
  { start = 0, frequency = 440, decay = 0.2, level = 1, bend = 0 },
): void {
  const from = Math.round(start * rate);
  let phase = 0;
  for (let i = from; i < out.length; i++) {
    const t = (i - from) / rate;
    const envelope = Math.exp(-t / decay);
    if (envelope < 1e-4) return;
    phase += (2 * Math.PI * frequency * (1 + bend * t)) / rate;
    // A millisecond of attack keeps the click out of it.
    out[i] += level * envelope * Math.min(1, t * 1000) * Math.sin(phase);
  }
}

/** Adds a burst of noise, filtered between two one-pole corners. */
function burst(
  out: Float32Array,
  rate: number,
  random: Random,
  { start = 0, decay = 0.01, level = 1, low = 200, high = 8000 },
): void {
  const from = Math.round(start * rate);
  const smooth = 1 - Math.exp((-2 * Math.PI * high) / rate);
  const trend = 1 - Math.exp((-2 * Math.PI * low) / rate);
  let fast = 0;
  let slow = 0;
  for (let i = from; i < out.length; i++) {
    const envelope = Math.exp(-(i - from) / rate / decay);
    if (envelope < 1e-4) return;
    fast += (random() * 2 - 1 - fast) * smooth;
    slow += (fast - slow) * trend;
    out[i] += level * envelope * (fast - slow);
  }
}

// How a wine glass's higher modes relate to its lowest.
const GLASS = [1, 2.32, 4.25, 6.63, 9.38];

function glass(
  out: Float32Array,
  rate: number,
  { start = 0, frequency = 1200, decay = 0.4, level = 0.2 },
): void {
  for (const [i, ratio] of GLASS.entries()) {
    if (frequency * ratio > rate * 0.4) continue;
    ring(out, rate, {
      start,
      frequency: frequency * ratio,
      decay: decay / (1 + 0.8 * i),
      level: level / (1 + 0.7 * i),
    });
  }
}

/** A spoon against a glass, asking for quiet. */
export function tap(rate: number, random: Random = Math.random): Float32Array {
  const out = seconds(rate, 2);
  burst(out, rate, random, { decay: 0.003, level: 0.35, low: 2500, high: 12000 });
  glass(out, rate, { frequency: 1460, decay: 0.45, level: 0.34 });
  return fadeOut(out, rate);
}

/** Two glasses meeting. */
export function clink(rate: number, random: Random = Math.random): Float32Array {
  const out = seconds(rate, 0.8);
  const contact = random() < 0.4 ? [0, between(0.05, 0.11, random)] : [0];
  for (const [i, start] of contact.entries()) {
    const level = 0.11 / (1 + i);
    burst(out, rate, random, { start, decay: 0.002, level: level * 1.6, low: 3000, high: 14000 });
    for (let k = 0; k < 2; k++) {
      glass(out, rate, {
        start,
        frequency: between(1500, 3100, random),
        decay: between(0.07, 0.2, random),
        level,
      });
    }
  }
  return fadeOut(out, rate);
}

/** A drink being poured: the note climbs as the glass fills. */
export function pour(rate: number, random: Random = Math.random): Float32Array {
  const length = between(2.2, 3, random);
  const out = seconds(rate, length + 0.2);
  for (let i = 0; i < 260; i++) {
    const at = random();
    ring(out, rate, {
      start: at * length,
      frequency: between(420, 950, random) * (1 + 1.1 * at),
      decay: between(0.006, 0.022, random),
      level: between(0.01, 0.045, random) * Math.min(1, 6 * at, 8 * (1 - at)),
      bend: 6,
    });
  }
  return out;
}

/** The front door, from across the room. */
export function door(rate: number, random: Random = Math.random): Float32Array {
  const out = seconds(rate, 0.9);
  burst(out, rate, random, { decay: 0.004, level: 0.25, low: 900, high: 5000 });
  burst(out, rate, random, { start: 0.42, decay: 0.05, level: 0.9, low: 50, high: 420 });
  ring(out, rate, { start: 0.42, frequency: 82, decay: 0.09, level: 0.35 });
  burst(out, rate, random, { start: 0.45, decay: 0.006, level: 0.3, low: 1200, high: 6000 });
  return out;
}
