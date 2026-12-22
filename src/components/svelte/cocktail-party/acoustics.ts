// How loud the party is. People raise their voices to be heard over the noise,
// the noise is people raising their voices, and past a certain number of
// guests a quiet party turns into a loud one (W. R. MacLean, "On the acoustics
// of cocktail parties", 1959, https://doi.org/10.1121/1.1907616).
//
// The numbers are from J. H. Rindel's model of noise in restaurants
// (https://doi.org/10.1016/j.apacoust.2010.07.005). Levels are decibels as
// you'd measure them in the room. Pure functions only.

export interface Place {
  // Metres, x to the right and y towards the listener's back.
  x: number;
  y: number;
}

export interface Room {
  width: number;
  depth: number;
}

/** Somebody or something making a noise, by its level at one metre. */
export interface Noise extends Place {
  level: number;
}

export const toPower = (db: number) => 10 ** (db / 10);
export const toDb = (power: number) => 10 * Math.log10(power);
export const toGain = (db: number) => 10 ** (db / 20);

export const distance = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);

/** Speech at a metre in a quiet room, and the noise at which it starts to rise. */
export const QUIET_VOICE = 55;
const NOTICED_NOISE = 45;
const LOMBARD_SLOPE = 0.5;
const SHOUT = 82;

const CEILING = 2.6;
const REVERBERATION_SECONDS = 0.5;
const ABSORPTION_PER_GUEST = 0.35;
// The mouth is closer to this than it could be to a point.
const NEAREST = 0.45;

/** The Lombard effect: how loudly people talk over this much noise. */
export function raisedVoice(noise: number): number {
  const over = Math.max(0, noise - NOTICED_NOISE);
  return Math.min(SHOUT, QUIET_VOICE + LOMBARD_SLOPE * over);
}

/** The room's sound absorption in square metres, by Sabine's formula. */
export function absorption({ width, depth }: Room, guests: number): number {
  return (0.16 * width * depth * CEILING) / REVERBERATION_SECONDS + ABSORPTION_PER_GUEST * guests;
}

/** How loud a voice is all over the room, against its level at one metre. */
export function reverberantDb(area: number): number {
  return 14 - toDb(area);
}

export function directDb(level: number, metres: number): number {
  return level - 20 * Math.log10(Math.max(NEAREST, metres));
}

/** The noise that fills the room, wherever you stand in it. */
export function roomNoise(noises: readonly Noise[], area: number, quiet: number): number {
  const power = noises.reduce((sum, { level }) => sum + toPower(level), 0);
  return toDb(power * toPower(reverberantDb(area)) + toPower(quiet));
}

/** Everything that reaches one place: the room's noise and what's nearby. */
export function levelAt(place: Place, noises: readonly Noise[], filling: number): number {
  const direct = noises.reduce(
    (sum, noise) => sum + toPower(directDb(noise.level, distance(place, noise))),
    0,
  );
  return toDb(direct + toPower(filling));
}

/** Eases `value` towards `target`, most of the way in `seconds`. */
export function ease(value: number, target: number, elapsed: number, seconds: number): number {
  return target + (value - target) * Math.exp(-elapsed / seconds);
}

/**
 * The room's echo, as a stereo impulse response: noise dying away, the high
 * notes sooner than the low. Its energy is 1 a side, so what goes in comes out
 * as loud.
 */
export function echo(sampleRate: number, random: () => number): [Float32Array, Float32Array] {
  const length = Math.round(sampleRate * REVERBERATION_SECONDS * 1.3);
  const side = () => {
    const samples = new Float32Array(length);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const seconds = i / sampleRate;
      // Silence until the first wall answers.
      const onset = Math.min(1, Math.max(0, (seconds - 0.006) / 0.012));
      const noise = random() * 2 - 1;
      // A one-pole filter that closes as the sound dies away.
      low += (noise - low) * (0.75 * Math.exp(-seconds / 0.16) + 0.08);
      samples[i] = low * onset * 10 ** ((-3 * seconds) / REVERBERATION_SECONDS);
    }
    const energy = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0));
    return samples.map((v) => v / energy);
  };
  return [side(), side()];
}
