import { describe, expect, it } from "vitest";
import { FRAME, SAMPLE_RATE } from "./engine";
import { join, plainLetters, type Sentence, SPEECH_RMS, splitSentences, timeWords } from "./speech";

describe("splitSentences", () => {
  it.each([
    ["No! It was a real joke.", ["No!", "It was a real joke."]],
    ["Dr. Swift is here. Hide.", ["Dr. Swift is here.", "Hide."]],
    ["Is that J. Hall?", ["Is that J. Hall?"]],
    ["Well, that's that", ["Well, that's that"]],
  ])("%j", (text, sentences) => {
    expect(splitSentences(text)).toEqual(sentences);
  });
});

it.each([
  ["Šimić", "Simic"],
  ["Søren Łuk", "Soren Luk"],
  ["Nguyễn at the café", "Nguyen at the cafe"],
])("%j is said as %j", (name, letters) => {
  expect(plainLetters(name)).toBe(letters);
});

// "hi you": silence, two phonemes, a space, two phonemes, a stop, silence.
const DURATIONS = Int32Array.of(10, 4, 6, 2, 5, 7, 3, 40);
const sentence = (text = "Hi you.", phonemes = "hˈ ju."): Sentence => {
  const frames = DURATIONS.reduce((a, b) => a + b, 0);
  const samples = Float32Array.from({ length: frames * FRAME }, (_, i) => {
    const frame = i / FRAME;
    return frame >= 10 && frame < 37 ? 0.02 * Math.sin(i / 5) : 0;
  });
  return { text, phonemes, durations: DURATIONS, samples };
};

describe("timeWords", () => {
  it("times each word by its phonemes", () => {
    expect(timeWords(sentence())).toEqual([
      { text: "Hi", start: 10, end: 20 },
      { text: "you.", start: 22, end: 34 },
    ]);
  });

  it("shares the time out when a word is said as several", () => {
    const words = timeWords(sentence("42", "hˈ ju."));
    expect(words).toHaveLength(1);
    expect(words[0]).toMatchObject({ text: "42", start: 10, end: 34 });
  });
});

describe("join", () => {
  it("trims the silence, evens out the level and keeps words in step with the sound", () => {
    const speech = join([sentence(), sentence()]);
    const seconds = speech.samples.length / SAMPLE_RATE;
    expect(seconds).toBeLessThan(1.3);
    expect(speech.words.map(({ text }) => text)).toEqual(["Hi", "you.", "Hi", "you."]);
    for (const { start, end } of speech.words) {
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(seconds);
      const middle = Math.round(((start + end) / 2) * SAMPLE_RATE);
      const around = speech.samples.subarray(middle - 100, middle + 100);
      const rms = Math.sqrt(around.reduce((sum, v) => sum + v * v, 0) / around.length);
      expect(rms).toBeGreaterThan(SPEECH_RMS / 2);
    }
    expect(speech.samples[0]).toBe(0);
  });
});
