// The party. Everybody's conversations, the noise they make between them, the
// rumour going round, and what reaches the visitor's ears.
//
// There's nothing here that needs a browser: a Crew does the talking, writing
// and playing, on its own clock. `tick` is called about ten times a second and
// `frame` for every picture.

import {
  absorption,
  directDb,
  distance,
  ease,
  levelAt,
  type Noise,
  type Place,
  QUIET_VOICE,
  raisedVoice,
  type Room,
  roomNoise,
} from "./acoustics";
import {
  type Chat,
  type Clip,
  dropSubject,
  mentions,
  type PlannedLine,
  type Playing,
  type Talk,
  type Topic,
  turnGap,
} from "./chat";
import { type Circle, Floor, type Person } from "./floor";
import type { Guest } from "./guests";
import type { Line, Scene } from "./lfm2/writer";
import {
  APPEARANCES,
  AWKWARD,
  CONFIDENCES,
  EXCUSES,
  GOSSIP,
  type Premise,
  PREMISES,
  RUMOURS,
  STRAGGLERS,
  SYMPATHY,
  TOASTS,
} from "./premises";
import { capacity, circleRadius, doorway, inside, walk } from "./room";
import { embroider, type Rumour } from "./rumours";
import script from "./script.json";
import {
  calledOutLoud,
  fillIn,
  gossipAbout,
  heard,
  passItOn,
  proposeToast,
  type Script,
  smallTalk,
} from "./talk";
import type { Speech } from "./voices/speech";

export interface SayOptions {
  at: number;
  rate: number;
  // Decibels at a metre.
  level: number;
  place: Place;
  // The circle it belongs to, for attention. Undefined speaks to the room.
  circle: number | undefined;
  // Stretches of the clip, in seconds of it, that catch the ear.
  lifts: readonly { start: number; end: number }[];
}

export type Effect = "tap" | "clink" | "pour" | "door";

/** What the visitor hears with: where they are and what they're attending to. */
export interface Ear {
  place: Place;
  // From 0, hearing everything, to 1, listening to one circle.
  focus: number;
  circle: number | undefined;
  // How loud it all is where they stand, in decibels.
  level: number;
}

export interface Crew {
  now: () => number;
  /** Turns a line into a clip, or undefined if it can't be said. */
  voice: (guest: Guest, text: string, liveliness: number) => Promise<Speech | undefined>;
  /** The language model, once it's here. */
  writer: { add: (scene: Scene) => void; drop: (id: number) => void } | undefined;
  say: (speech: Speech, options: SayOptions) => Playing;
  effect: (effect: Effect, place: Place, at: number) => void;
  listen: (ear: Ear) => void;
}

export interface CaptionWord {
  text: string;
  // Whether the visitor could make it out.
  clear: boolean;
  // Their own name, or the rumour.
  marked: boolean;
}

export interface Caption {
  id: number;
  name: string;
  ink: number;
  words: CaptionWord[];
}

/** Something said about the visitor when they weren't supposed to hear it. */
export interface Remark {
  by: string;
  text: string;
}

/** A scene on order from the language model. */
interface Commission {
  circle: Circle | undefined;
  cast: Map<string, Person>;
  topic: Topic;
  passesOn?: PlannedLine["passesOn"];
  // For a line that goes to the whole room, not into a conversation.
  deliver?: (text: string) => void;
}

const SAMPLE_RATE = 24000;
// How far ahead of the clock lines are lined up.
const AHEAD = 0.32;
// The music and the room itself.
const QUIET_ROOM = 44;
const LINES_PER_SCENE = 6;
// How long a circle waits for the language model before talking anyway.
const PATIENCE = 4;
const CAPTIONS = 5;
/** Walking up to people talking about you makes them stop. */
const CAUGHT_METRES = 1.1;
const LISTENING_PACE = 1.5;
// How much further than anything else your own name carries, and a rumour.
const NAME_DB = 16;
const RUMOUR_DB = 5;

export const GUEST_INKS = 6;
/** Inks 0 and 7 are the visitor's and the rumour's. */
export const RUMOUR_INK = 7;

const appeal = ({ chat }: Circle) => (chat.topic === "rumour" ? 4 : 0);

export class Party {
  readonly floor: Floor;
  /** The visitor, what's on their name tag, and what people call them. */
  readonly you: Place & { name: string; called: string; goal: Place } = {
    x: 0,
    y: 0,
    name: "",
    called: "",
    goal: { x: 0, y: 0 },
  };
  /** Whether the visitor drifts about by themselves. */
  wandering = true;
  leaningIn = false;
  focus = 0;
  attended: Circle | undefined;
  noise = QUIET_ROOM;
  hushed = false;
  rumour: Rumour = { id: 0, tellings: [] };
  captions: Caption[] = [];
  /** What's been said about them. They'll have caught their name, if that. */
  remarks: Remark[] = [];

  readonly #crew: Crew;
  readonly #random: () => number;
  #guests: readonly Guest[] = [];
  #crowd = 2;
  #last: number;
  #nextArrival = 0;
  #nextMove: number;
  #nextGossip = Infinity;
  #nextEffect: number;
  #nextRumour: number;
  #nextStop = 0;
  #visited: Circle[] = [];
  #premises: Premise[] = [];
  #script: number[] = [];
  readonly #commissions = new Map<number, Commission>();
  #ids = 0;
  #appointments: { time: number; resolve: () => void }[] = [];
  #over = false;

  constructor(crew: Crew, room: Room, random: () => number = Math.random) {
    this.#crew = crew;
    this.#random = random;
    this.floor = new Floor(room, GUEST_INKS, random);
    this.#last = crew.now();
    this.#nextMove = this.#last + 14;
    this.#nextEffect = this.#last + 5;
    this.#nextRumour = this.#last + 9;
    const door = doorway(room);
    Object.assign(this.you, { x: door.x, y: door.y - 1.2, goal: { x: door.x, y: door.y - 1.2 } });
  }

  // ---- The guest list ----

  /** Everyone who could come. It grows as their voices arrive. */
  invite(guests: readonly Guest[]): void {
    this.#guests = guests;
  }

  get crowd(): number {
    return this.#crowd;
  }

  /** The most people the room has space for. */
  get fullHouse(): number {
    return capacity(this.floor.room) * 3;
  }

  setCrowd(crowd: number): void {
    this.#crowd = Math.max(2, Math.round(crowd));
  }

  setName(name: string): void {
    this.you.name = name;
    this.you.called = name && calledOutLoud(name);
    this.#nextGossip = name ? this.#crew.now() + 6 : Infinity;
  }

  resize(room: Room): void {
    const { room: old } = this.floor;
    this.floor.resize(room);
    for (const place of [this.you, this.you.goal]) {
      place.x *= room.width / old.width;
      place.y *= room.depth / old.depth;
    }
  }

  // ---- What the visitor can do ----

  walkTo(place: Place): void {
    this.wandering = false;
    this.you.goal = inside(place, this.floor.room, 0.3);
  }

  startRumour(text: string): Person | undefined {
    const first = this.floor.here.toSorted(
      (a, b) => distance(a, this.you) - distance(b, this.you),
    )[0];
    if (!first?.circle) return undefined;
    this.#seed(text, this.you.name || "You", first);
    dropSubject(first.circle.chat);
    first.circle.chat.opener = first;
    return first;
  }

  #seed(text: string, by: string, first: Person) {
    this.rumour = {
      id: this.rumour.id + 1,
      tellings: [{ by, to: [first.guest.name], text, from: undefined }],
    };
    first.heard = { rumour: this.rumour.id, telling: 0 };
    this.#nextRumour = Infinity;
  }

  /** The party's over: nothing already asked for will be said. */
  end(): void {
    this.#over = true;
    for (const { resolve } of this.#appointments) resolve();
  }

  // ---- Every tenth of a second ----

  tick(): void {
    const now = this.#crew.now();
    const elapsed = Math.min(0.5, Math.max(0, now - this.#last));
    this.#last = now;
    for (const { resolve } of this.#appointments.filter(({ time }) => time <= now)) resolve();
    this.#appointments = this.#appointments.filter(({ time }) => time > now);
    if (!this.hushed) this.#comeAndGo(now);
    for (const person of this.floor.step(elapsed)) this.#welcome(person);
    this.#getLouder(now, elapsed);
    if (!this.hushed) {
      this.#mingle(now);
      this.#circulate(now);
      for (const circle of this.floor.circles) this.#keepTalking(circle, now);
    }
    this.#listen(now, elapsed);
  }

  #comeAndGo(now: number) {
    const staying = this.floor.people.filter((person) => !person.leaving);
    const crowd = Math.min(this.#crowd, this.fullHouse);
    if (staying.length > crowd) {
      const leaver = staying.findLast((person) => !person.talk);
      if (leaver) this.floor.seeOut(leaver);
    } else if (staying.length < crowd && now >= this.#nextArrival) {
      const next = this.#guests.find(
        (guest) => !this.floor.people.some((person) => person.guest.name === guest.name),
      );
      if (!next) return;
      const early = this.floor.people.length < 4;
      this.floor.arrive(next, early);
      if (!early && this.#random() < 0.3) this.#crew.effect("door", doorway(this.floor.room), now);
      this.#nextArrival = early ? now : now + 0.4 + this.#random();
    }
  }

  /**
   * Somebody new gets the next word, and the old subject is dropped, unless
   * it's too good to drop.
   */
  #welcome(person: Person) {
    const { circle } = person;
    if (!circle || circle.people.length < 2 || this.hushed) return;
    if (circle.chat.topic !== "small talk") {
      circle.chat.opener = person;
      return;
    }
    dropSubject(circle.chat);
    circle.chat.opener = person;
    if (this.#random() < 0.3) {
      circle.chat.lines.push({ speaker: person, text: this.#pick(APPEARANCES) });
    }
  }

  #mingle(now: number) {
    if (now < this.#nextMove) return;
    this.#nextMove = now + (4 + 9 * this.#random()) * (14 / Math.max(8, this.floor.people.length));
    const knows = (person: Person) => person.heard?.rumour === this.rumour.id;
    const moved = this.floor.mingle(
      // People with a rumour nobody here hasn't heard get restless.
      (person) => (knows(person) && person.circle!.people.every(knows) ? 6 : 1),
      (person, circle) => (knows(person) && !circle.people.some(knows) ? 4 : 1),
    );
    if (moved && this.#random() < 0.35) this.#mutter(moved, this.#pick(EXCUSES));
  }

  /** Glasses, drinks and the start of a rumour. */
  #circulate(now: number) {
    if (now >= this.#nextEffect) {
      this.#nextEffect = now + 3 + 8 * this.#random();
      const { people, room } = this.floor;
      const person = this.#pick(people);
      if (this.#random() < 0.25) {
        this.#crew.effect("pour", { x: room.width - 0.8, y: 0.6 }, now + 0.1);
      } else if (person) {
        this.#crew.effect("clink", person, now + 0.1);
      }
    }
    if (now >= this.#nextRumour && this.floor.here.length > 3) {
      this.#seed(this.#pick(RUMOURS), "Somebody", this.#pick(this.floor.here));
    }
  }

  // ---- Conversation ----

  #keepTalking(circle: Circle, now: number) {
    const { chat } = circle;
    if (chat.talk && now >= chat.talk.end) chat.talk = undefined;
    if (circle.people.filter((person) => person.here).length < 2) return;
    this.#changeSubjectIfCaught(circle, now);

    const inHand = chat.lines.length + chat.clips.length + chat.voicing;
    if (inHand < 2 && chat.scene === undefined) this.#plan(circle, now);
    else if (inHand === 0 && now - chat.asked > PATIENCE) this.#readFromScript(circle);

    while (chat.lines.length > 0 && chat.clips.length + chat.voicing < 2) {
      const line = chat.lines.shift()!;
      if (line.speaker.circle === circle) this.#voice(chat, line);
    }
    if (chat.clips.length > 0 && now > chat.free - AHEAD) {
      const clip = chat.clips.shift()!;
      if (clip.line.speaker.circle === circle) {
        this.#say(circle, clip, Math.max(now + 0.04, chat.free));
      }
    }
  }

  #voice(chat: Chat, line: PlannedLine) {
    const { round } = chat;
    chat.voicing++;
    void this.#clip(line.speaker, line.text).then((speech) => {
      if (chat.round !== round) return;
      chat.voicing--;
      if (speech) chat.clips.push({ line, speech });
    });
  }

  /** The more somebody has to raise their voice, the more it moves about. */
  #clip(person: Person, text: string): Promise<Speech | undefined> {
    const liveliness = 1 + Math.max(0, person.level - QUIET_VOICE) * 0.018;
    return this.#crew.voice(person.guest, text, liveliness);
  }

  #say(circle: Circle, clip: Clip, at: number) {
    const { chat } = circle;
    // An interruption: the last person gives way.
    if (chat.talk && chat.talk.end > at + 0.05) this.#cutOff(chat.talk, at + 0.12, 0.25);
    const talk = this.#utter(clip, at, clip.line.speaker.level + 3 * this.#random() - 1.5, circle);
    chat.talk = talk;
    chat.free = talk.end + turnGap(clip.line.text, this.#random);
    if (chat.lines.length + chat.clips.length + chat.voicing === 0) chat.free += 0.5;
    if (clip.line.passesOn) this.#passOn(circle, clip.line, at);
    if (clip.speech.words.some(({ text }) => mentions(text, this.you.called))) {
      this.remarks.push({ by: clip.line.speaker.guest.name, text: clip.line.text });
    }
    this.#react(circle, talk);
  }

  #utter(clip: Clip, at: number, level: number, circle?: Circle): Talk {
    const { speaker } = clip.line;
    const { rate } = speaker.guest;
    const lifts = clip.speech.words.filter((word) => mentions(word.text, this.you.called));
    const playing = this.#crew.say(clip.speech, {
      at,
      rate,
      level,
      place: speaker,
      circle: circle?.id,
      lifts,
    });
    const end = at + clip.speech.samples.length / SAMPLE_RATE / rate;
    const talk: Talk = { ...clip, at, end, rate, playing, begun: 0 };
    speaker.talk = talk;
    return talk;
  }

  #cutOff(talk: Talk, at: number, seconds: number) {
    talk.playing.hush(at, seconds);
    talk.end = Math.min(talk.end, at + seconds);
  }

  /** Listeners murmur along to a long story, and laugh at some of it. */
  #react(circle: Circle, talk: Talk) {
    const listeners = circle.people.filter(
      (person) => person.here && person !== talk.line.speaker && !person.talk,
    );
    const listener = this.#pick(listeners);
    if (!listener) return;
    const length = talk.end - talk.at;
    if (length > 2.6 && this.#random() < 0.3) {
      this.#mutter(listener, this.#pick(["Mm.", "Yeah.", "Right.", "Mm-hm.", "Oh."]), {
        at: talk.at + length * (0.35 + 0.4 * this.#random()),
        quieter: 7,
      });
    } else if (this.#random() < 0.16) {
      this.#mutter(listener, this.#pick(["Ha ha ha ha!", "Ha ha!", "Ha ha ha ha ha!"]), {
        at: talk.end - 0.15 + 0.3 * this.#random(),
        quieter: 1,
      });
    }
  }

  /** Something said on the side, that nobody waits for. */
  #mutter(person: Person, text: string, { at = 0, quieter = 0 } = {}) {
    void this.#clip(person, text).then((speech) => {
      const now = this.#crew.now();
      if (!speech || person.talk || this.hushed || this.#over || (at && now > at)) return;
      this.#utter(
        { line: { speaker: person, text }, speech },
        Math.max(now + 0.04, at),
        person.level - quieter,
        person.circle,
      );
    });
  }

  #changeSubjectIfCaught(circle: Circle, now: number) {
    const { chat } = circle;
    if (chat.topic !== "gossip") return;
    if (distance(this.you, circle) > circleRadius(circle.people.length) + CAUGHT_METRES) return;
    if (chat.talk) this.#cutOff(chat.talk, now + 0.05, 0.3);
    dropSubject(chat);
    const speaker = this.#pick(circle.people.filter((person) => person.here));
    chat.free = now + 1.1;
    chat.lines.push({ speaker, text: fillIn(this.#pick(AWKWARD), { you: this.you.called }) });
  }

  // ---- What they talk about ----

  #plan(circle: Circle, now: number) {
    const { chat } = circle;
    const cast = this.#shuffled(circle.people.filter((person) => person.here));
    if (chat.opener && cast.includes(chat.opener)) {
      cast.unshift(...cast.splice(cast.indexOf(chat.opener), 1));
    }
    chat.opener = undefined;

    const teller = cast.find((person) => this.#hasNewsFor(person, cast));
    if (teller) {
      this.#planRumour(circle, teller, cast, now);
      return;
    }
    if (this.you.called && now >= this.#nextGossip && circle !== this.floor.nearest(this.you)) {
      this.#nextGossip = now + 16 + 22 * this.#random();
      this.#planGossip(circle, cast, now);
      return;
    }
    chat.topic = "small talk";
    if (!this.#crew.writer) {
      this.#readFromScript(circle);
      return;
    }
    if (this.#premises.length === 0) this.#premises = this.#shuffled(PREMISES);
    const names = cast.map((person) => person.guest.name);
    this.#commission(
      smallTalk(names, this.#premises.pop()!, LINES_PER_SCENE, this.#random),
      { circle, cast, topic: "small talk" },
      now,
    );
  }

  /** Whether somebody has a rumour, or a much later version, that others don't. */
  #hasNewsFor(person: Person, cast: readonly Person[]): boolean {
    const { id } = this.rumour;
    if (person.heard?.rumour !== id) return false;
    const { telling } = person.heard;
    return cast.some(({ heard: other }) => other?.rumour !== id || other.telling < telling - 7);
  }

  #planRumour(circle: Circle, teller: Person, cast: readonly Person[], now: number) {
    const others = cast.filter((person) => person !== teller);
    const { telling } = teller.heard!;
    const { text } = this.rumour.tellings[telling];
    const confidence = this.#pick(CONFIDENCES);
    circle.chat.topic = "rumour";
    if (this.#crew.writer) {
      const everyone = [teller, ...others];
      const names = everyone.map((person) => person.guest.name);
      this.#commission(
        passItOn(text, names, confidence, 4, this.#random),
        { circle, cast: everyone, topic: "rumour", passesOn: { telling, confidence } },
        now,
      );
      return;
    }
    const present = this.floor.here.map((person) => person.guest.name);
    const version = embroider(text, present, this.#random);
    circle.chat.lines.push(
      {
        speaker: teller,
        text: `${confidence} ${version}.`,
        passesOn: { telling, confidence },
      },
      { speaker: others[0], text: this.#pick(SYMPATHY) },
    );
  }

  #planGossip(circle: Circle, cast: readonly Person[], now: number) {
    circle.chat.topic = "gossip";
    if (!this.#crew.writer) {
      this.#readFromScript(circle);
      return;
    }
    const names = cast.map((person) => person.guest.name);
    this.#commission(
      gossipAbout(this.you.called, names, this.#pick(GOSSIP), LINES_PER_SCENE, this.#random),
      { circle, cast, topic: "gossip" },
      now,
    );
  }

  #commission(
    { prompt, turns, never }: Script,
    { cast, ...rest }: Omit<Commission, "cast"> & { cast: readonly Person[] },
    now: number,
  ) {
    const id = this.#ids++;
    this.#commissions.set(id, {
      ...rest,
      cast: new Map(cast.map((person) => [person.guest.name, person])),
    });
    if (rest.circle) Object.assign(rest.circle.chat, { scene: id, asked: now });
    this.#crew.writer?.add({ id, prompt, turns, never });
  }

  /** Lines from the language model, and the scenes it has finished. */
  receive(lines: readonly Line[], done: readonly number[]): void {
    for (const { scene, turn, speaker, text } of lines) {
      const commission = this.#commissions.get(scene);
      const person = commission?.cast.get(speaker);
      if (!commission || !person || !text) continue;
      const { circle, deliver, passesOn } = commission;
      deliver?.(text);
      if (circle?.chat.scene !== scene) {
        // They've moved on. Leave the rest unwritten.
        if (!deliver) this.#crew.writer?.drop(scene);
        continue;
      }
      circle.chat.lines.push({
        speaker: person,
        text,
        passesOn: turn === 0 ? passesOn : undefined,
      });
    }
    for (const scene of done) {
      const chat = this.#commissions.get(scene)?.circle?.chat;
      if (chat?.scene === scene) chat.scene = undefined;
      this.#commissions.delete(scene);
    }
  }

  /** The language model has gone. Anything it owed is forgotten. */
  writerLost(): void {
    for (const [id, { circle }] of this.#commissions) {
      if (circle?.chat.scene === id) circle.chat.scene = undefined;
    }
    this.#commissions.clear();
  }

  /** Small talk written beforehand, for when the language model isn't here. */
  #readFromScript({ chat, people }: Circle) {
    const cast = this.#shuffled(people.filter((person) => person.here));
    const about = chat.topic === "gossip";
    const scenes = about ? script.gossip : script.talk;
    const suits = (who: string) => new Set(who).size <= cast.length;
    if (!about && this.#script.length === 0) this.#script = this.#shuffled(script.talk.keys());
    const next = about ? -1 : this.#script.findIndex((i) => suits(script.talk[i].who));
    const scene = about
      ? this.#pick(scenes.filter(({ who }) => suits(who)))
      : script.talk[next < 0 ? 0 : this.#script.splice(next, 1)[0]];
    const [a, b, c] = cast.map((person) => person.guest.name);
    for (const [i, text] of scene.said.entries()) {
      const speaker = cast["abc".indexOf(scene.who[i])];
      if (speaker)
        chat.lines.push({ speaker, text: fillIn(text, { a, b, c, you: this.you.called }) });
    }
  }

  // ---- The rumour ----

  #passOn(circle: Circle, { speaker, text, passesOn }: PlannedLine, now: number) {
    const { id, tellings } = this.rumour;
    if (!passesOn || speaker.heard?.rumour !== id) return;
    const listeners = circle.people.filter((person) => person.here && person !== speaker);
    const from = passesOn.telling;
    tellings.push({
      by: speaker.guest.name,
      to: listeners.map((person) => person.guest.name),
      text: heard(text, passesOn.confidence) ?? tellings[from].text,
      from,
    });
    for (const person of [speaker, ...listeners]) {
      person.heard = { rumour: id, telling: tellings.length - 1 };
    }
    // It's burning a hole in somebody's pocket.
    this.#nextMove = Math.min(this.#nextMove, now + 5 + 4 * this.#random());
  }

  // ---- A toast ----

  /**
   * A few taps on a glass. The room goes quiet a circle at a time, somebody is
   * caught finishing a sentence, and somebody else has to say something.
   */
  async tapGlass(): Promise<void> {
    const { here } = this.floor;
    if (this.hushed || here.length < 3) return;
    const crew = this.#crew;
    const started = crew.now();
    this.hushed = true;
    for (let i = 0; i < 4; i++) crew.effect("tap", { ...this.you }, started + 0.06 + 0.27 * i);

    const byDistance = here.toSorted((a, b) => distance(a, this.you) - distance(b, this.you));
    const speaker = byDistance[0];
    const straggler = byDistance.at(-1)!;
    const guestOfHonour = this.you.called || "the host";
    const latecomer = this.#clip(straggler, this.#pick(STRAGGLERS));
    const toast = this.#writeToast(speaker, guestOfHonour).then((text) =>
      this.#clip(speaker, `${text} To ${guestOfHonour}!`),
    );
    const cheers = here
      .filter((person) => person !== speaker)
      .map(async (person) => {
        const text = this.#random() < 0.6 ? `${guestOfHonour}!` : "Cheers!";
        const speech = await this.#clip(person, text.replace(/^t/, "T"));
        return speech && { line: { speaker: person, text }, speech };
      });

    for (const circle of this.floor.circles) {
      const { chat } = circle;
      const noticed = started + 0.6 + distance(circle, this.you) / 11 + 0.5 * this.#random();
      if (chat.talk) this.#cutOff(chat.talk, noticed, 0.35);
      dropSubject(chat);
      chat.free = Infinity;
    }

    // Each part is spoken when its moment comes, and not lined up beforehand,
    // so that nobody's words are in the picture before they've said them.
    let quiet = started + 3.3;
    const say = async (speech: Speech | undefined, person: Person, level: number) => {
      await this.#until(quiet - AHEAD);
      if (!speech || this.#over) return;
      const clip = { line: { speaker: person, text: "" }, speech };
      quiet = this.#utter(clip, Math.max(crew.now() + 0.05, quiet), level).end;
    };
    if (straggler.circle !== speaker.circle) {
      await say(await latecomer, straggler, 66);
      quiet += 1.3;
    }
    await say(await toast, speaker, 67);
    const glasses = await Promise.all(cheers);
    await this.#until(quiet);
    if (this.#over) return;
    const start = Math.max(crew.now() + 0.08, quiet + 0.15);
    for (const clip of glasses) {
      if (!clip) continue;
      this.#utter(clip, start + 0.45 * this.#random() ** 1.4, 57 + 6 * this.#random());
      if (this.#random() < 0.6) {
        crew.effect("clink", clip.line.speaker, start + 0.4 + 1.3 * this.#random());
      }
    }
    for (const { chat } of this.floor.circles) chat.free = start + 1.5 + 2.6 * this.#random();
    await this.#until(start + 1);
    for (const person of this.floor.people) person.level = QUIET_VOICE;
    this.hushed = false;
  }

  /** Waits for a time on the audio clock, to the nearest tick. */
  #until(time: number): Promise<void> {
    return new Promise((resolve) => {
      if (this.#over) resolve();
      else this.#appointments.push({ time, resolve });
    });
  }

  /** A few words from the model, if it can find them before it gets awkward. */
  #writeToast(speaker: Person, to: string): Promise<string> {
    const prepared = fillIn(this.#pick(TOASTS), { you: to });
    if (!this.#crew.writer) return Promise.resolve(prepared);
    return new Promise((resolve) => {
      setTimeout(resolve, 3500, prepared);
      this.#commission(
        proposeToast(speaker.guest.name, to),
        { circle: undefined, cast: [speaker], topic: "small talk", deliver: resolve },
        this.#crew.now(),
      );
    });
  }

  // ---- The noise ----

  #noises(now: number): (Noise & { person: Person })[] {
    return this.floor.people
      .filter(({ talk }) => talk && talk.at <= now && now < talk.end)
      .map((person) => ({ x: person.x, y: person.y, level: person.level, person }));
  }

  /** Everyone talks over the noise, which is everyone talking over the noise. */
  #getLouder(now: number, elapsed: number) {
    const { people, room } = this.floor;
    const area = absorption(room, people.length);
    const noise = roomNoise(this.#noises(now), area, QUIET_ROOM);
    this.noise = ease(this.noise, noise, elapsed, noise > this.noise ? 0.7 : 0.9);
    for (const person of people) {
      person.level = ease(person.level, raisedVoice(this.noise), elapsed, 1.6);
      person.talk?.playing.move(person);
    }
  }

  // ---- The visitor's ears ----

  #listen(now: number, elapsed: number) {
    const { you, floor } = this;
    if (this.wandering && !this.leaningIn) this.#wander(now);
    Object.assign(you, walk(you, you.goal, elapsed, LISTENING_PACE));

    const nearest = floor.nearest(you, 3);
    // Attention doesn't jump to somebody only slightly closer.
    if (
      !this.attended ||
      !floor.circles.includes(this.attended) ||
      (nearest && distance(you, nearest) < distance(you, this.attended) - 0.35)
    ) {
      this.attended = nearest;
    }
    const focus = this.leaningIn && this.attended && !this.hushed ? 1 : 0;
    this.focus = ease(this.focus, focus, elapsed, focus ? 0.22 : 0.4);
    this.#crew.listen({
      place: you,
      focus: this.focus,
      circle: this.attended?.id,
      level: levelAt(you, this.#noises(now), this.noise),
    });
  }

  /** From circle to circle, stopping to listen at each. */
  #wander(now: number) {
    if (now < this.#nextStop || this.floor.circles.length === 0) return;
    const { circles } = this.floor;
    this.#visited = this.#visited.filter((circle) => circles.includes(circle)).slice(-3);
    const fresh = circles.filter(
      ({ chat, people }) => chat.topic !== "gossip" && people.filter((p) => p.here).length > 1,
    );
    const next = fresh
      .filter((circle) => !this.#visited.includes(circle))
      .toSorted((a, b) => {
        // Rather a rumour than the next circle along.
        return distance(this.you, a) - appeal(a) - (distance(this.you, b) - appeal(b));
      })[0];
    if (!next) return;
    this.#visited.push(next);
    this.you.goal = this.#earshot(next);
    this.#nextStop = now + 13 + 9 * this.#random();
  }

  /** Just outside a circle, on the near side of it. */
  #earshot(circle: Circle): Place {
    const gap = Math.max(0.01, distance(this.you, circle));
    const reach = circleRadius(circle.people.length) + 0.55;
    return inside(
      {
        x: circle.x + ((this.you.x - circle.x) * reach) / gap,
        y: circle.y + ((this.you.y - circle.y) * reach) / gap,
      },
      this.floor.room,
      0.3,
    );
  }

  // ---- The picture ----

  /** Brings everybody's ripples, and the captions, up to the moment. */
  frame(elapsed: number): void {
    const now = this.#crew.now();
    for (const person of this.floor.people) {
      const { talk, ripples } = person;
      if (!talk || now < talk.at) {
        ripples.rest(elapsed);
        continue;
      }
      const { words } = talk.speech;
      // Somebody cut off gets no further than where they were.
      const time = (Math.min(now, talk.end) - talk.at) * talk.rate;
      while (words[talk.begun]?.start <= time) {
        const word = words[talk.begun];
        const named = mentions(word.text, this.you.called);
        ripples.begin({ text: word.text, loudness: word.loudness, ...this.#mark(talk, named) });
        this.#caption(person, talk, named, now);
        talk.begun++;
      }
      const word = words[talk.begun - 1];
      if (word && time < word.end) ripples.say((time - word.start) / (word.end - word.start));
      else if (!word || time > word.end + 0.06) ripples.rest(elapsed);
      if (now >= talk.end) person.talk = undefined;
    }
  }

  #mark(talk: Talk, named: boolean): { carry: number; ink?: number } {
    if (named) return { carry: NAME_DB, ink: 0 };
    return talk.line.passesOn ? { carry: RUMOUR_DB, ink: RUMOUR_INK } : { carry: 0 };
  }

  /** How far a voice is above everything else, a metre from the speaker. */
  margin(person: Person): number {
    const attention = person.circle === this.attended ? 9 : -9;
    return person.level - this.noise + this.focus * attention;
  }

  /**
   * Adds a word to the captions, if the visitor is listening to whoever said
   * it. From anybody else, all they'll catch is their own name.
   */
  #caption(person: Person, talk: Talk, named: boolean, now: number) {
    const listening = this.hushed || person.circle === this.attended;
    if (!listening && !named) return;
    const { text, loudness } = talk.speech.words[talk.begun];
    const heardAt = directDb(person.level + loudness, distance(this.you, person));
    const others = this.#noises(now).filter((noise) => noise.person !== person);
    const over = heardAt - levelAt(this.you, others, this.noise);
    const clear = named || over + 9 * this.focus > -9;
    // People talk at the same time, and each keeps their own line.
    let caption = this.captions.find(({ id }) => id === talk.caption);
    if (!caption) {
      caption = { id: this.#ids++, name: person.guest.name, ink: person.ink, words: [] };
      talk.caption = caption.id;
      this.captions = [...this.captions, caption].slice(-CAPTIONS);
    }
    const missed = { text: "", clear: false, marked: false };
    if (!listening) caption.words.push(missed);
    caption.words.push({ text, clear, marked: named || talk.line.passesOn !== undefined });
    if (!listening) caption.words.push(missed);
  }

  // ---- Chance ----

  #pick<T>(items: readonly T[]): T {
    return items[Math.floor(this.#random() * items.length)];
  }

  #shuffled<T>(items: Iterable<T>): T[] {
    return Array.from(items, (item) => ({ item, order: this.#random() }))
      .toSorted((a, b) => a.order - b.order)
      .map(({ item }) => item);
  }
}
