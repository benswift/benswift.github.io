import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../wall";
import {
  absorption,
  echo,
  levelAt,
  type Noise,
  QUIET_VOICE,
  raisedVoice,
  type Room,
  roomNoise,
} from "./acoustics";

const room: Room = { width: 15, depth: 8 };

/** Lets a room of talkers settle on how loudly to talk. */
function settle(talkers: number, guests = talkers * 3): { voice: number; noise: number } {
  const area = absorption(room, guests);
  let voice = QUIET_VOICE;
  let noise = 0;
  for (let i = 0; i < 100; i++) {
    const noises: Noise[] = Array.from({ length: talkers }, () => ({ x: 0, y: 0, level: voice }));
    noise = roomNoise(noises, area, 0);
    voice = raisedVoice(noise);
  }
  return { voice, noise };
}

describe("the Lombard effect", () => {
  it("leaves voices alone in a quiet room", () => {
    expect(raisedVoice(30)).toBe(QUIET_VOICE);
    expect(raisedVoice(45)).toBe(QUIET_VOICE);
  });

  it("raises a voice by half of what the noise goes up", () => {
    expect(raisedVoice(65) - raisedVoice(55)).toBeCloseTo(5);
  });

  it("settles on the level Rindel's formula gives", () => {
    for (const talkers of [3, 6, 12]) {
      const predicted = 93 - 20 * Math.log10(absorption(room, talkers * 3) / talkers);
      expect(settle(talkers).noise).toBeCloseTo(predicted, 0);
    }
  });

  it("makes twice the guests 6 dB louder, and not 3", () => {
    expect(settle(12, 30).noise - settle(6, 30).noise).toBeCloseTo(6, 0);
  });
});

describe("levelAt", () => {
  it("is louder beside somebody than across the room from them", () => {
    const talker = { x: 2, y: 2, level: 60 };
    expect(levelAt({ x: 2.5, y: 2 }, [talker], 40)).toBeGreaterThan(
      levelAt({ x: 9, y: 6 }, [talker], 40) + 10,
    );
  });
});

describe("echo", () => {
  it("dies away, and gives back as much energy as it's given", () => {
    const [left, right] = echo(8000, mulberry32(1));
    for (const side of [left, right]) {
      expect(side.reduce((sum, v) => sum + v * v, 0)).toBeCloseTo(1);
      const early = side.slice(0, 1600).reduce((sum, v) => sum + v * v, 0);
      expect(early).toBeGreaterThan(0.9);
    }
    expect(left).not.toEqual(right);
  });
});
