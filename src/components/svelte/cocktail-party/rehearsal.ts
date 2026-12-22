// A party with nobody there: understudies who mouth their lines on a clock
// that can run as fast as you like. It makes the still picture on the door,
// and it's how the tests throw a party without a browser.

import type { Room } from "./acoustics";
import { mulberry32 } from "../../wall";
import { type Guest, guestList } from "./guests";
import { type Crew, type Ear, type Effect, Party, type SayOptions } from "./party";
import type { Speech } from "./voices/speech";
import { VOICE_NAMES } from "./voices/voices";

const SAMPLE_RATE = 24000;
const TICK = 0.1;

/** A silent clip with its words timed as somebody might say them. */
export function mouth(text: string, speed: number, random: () => number): Speech {
  let at = 0.03;
  const words = text.split(/\s+/).map((word) => {
    const start = at;
    const end = start + (0.07 + 0.05 * word.length) / speed;
    at = end + (/[.!?,]$/.test(word) ? 0.3 : 0.03) / speed;
    return { text: word, start, end, loudness: 8 * random() - 5 };
  });
  return { samples: new Float32Array(Math.ceil(at * SAMPLE_RATE)), words };
}

export interface Said extends SayOptions {
  text: string;
  hushed: boolean;
}

export class Understudies implements Crew {
  time = 0;
  writer: Crew["writer"];
  readonly said: Said[] = [];
  readonly effects: { effect: Effect; at: number }[] = [];
  ear: Ear | undefined;
  readonly #random: () => number;

  constructor(random: () => number) {
    this.#random = random;
  }

  now = () => this.time;
  voice = ({ rate, tempo }: Guest, text: string) =>
    Promise.resolve(mouth(text, tempo / rate, this.#random));
  say = (speech: Speech, options: SayOptions) => {
    const said = { ...options, text: speech.words.map((w) => w.text).join(" "), hushed: false };
    this.said.push(said);
    return {
      move: () => {},
      hush: () => {
        said.hushed = true;
      },
    };
  };
  effect = (effect: Effect, _: unknown, at: number) => {
    this.effects.push({ effect, at });
  };
  listen = (ear: Ear) => {
    this.ear = ear;
  };
}

/** Lets `seconds` of a party go by at once. */
export async function runParty(party: Party, crew: Understudies, seconds: number): Promise<void> {
  for (let i = 0; i < Math.round(seconds / TICK); i++) {
    crew.time += TICK;
    party.tick();
    party.frame(TICK);
    // Clips arrive between one tick and the next.
    await Promise.resolve();
    await Promise.resolve();
  }
}

/** The same party every time, already in full swing. */
export async function rehearse(room: Room, seed = 7, seconds = 40): Promise<Party> {
  const random = mulberry32(seed);
  const crew = new Understudies(random);
  const party = new Party(crew, room, random);
  party.invite(guestList(VOICE_NAMES));
  party.setCrowd(party.fullHouse);
  await runParty(party, crew, seconds);
  return party;
}
