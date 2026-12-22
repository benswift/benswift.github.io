import { beforeEach, describe, expect, it } from "vitest";
import { mulberry32 } from "../../wall";
import { distance } from "./acoustics";
import { guestList } from "./guests";
import type { Scene } from "./lfm2/writer";
import { Party } from "./party";
import { AWKWARD, STRAGGLERS } from "./premises";
import { rehearse, runParty, Understudies } from "./rehearsal";
import { LARGEST_CIRCLE } from "./room";
import { VOICE_NAMES } from "./voices/voices";

const ROOM = { width: 15, depth: 8 };

let crew: Understudies;
let party: Party;

function open({ crowd = 24, name = "", seed = 3 } = {}) {
  const random = mulberry32(seed);
  crew = new Understudies(random);
  party = new Party(crew, ROOM, random);
  party.invite(guestList(VOICE_NAMES));
  party.setCrowd(crowd);
  party.setName(name);
}

const wait = (seconds: number) => runParty(party, crew, seconds);
const talking = () => party.floor.people.filter(({ talk }) => talk && talk.at <= crew.time).length;

beforeEach(() => open());

describe("the guests", () => {
  it("start talking straight away, and keep arriving until everyone's here", async () => {
    await wait(1.5);
    expect(crew.said.length).toBeGreaterThan(0);
    await wait(40);
    expect(party.floor.people).toHaveLength(24);
  });

  it("stand in circles of two to four, spread about the room", async () => {
    await wait(90);
    const { circles, people } = party.floor;
    const settled = circles.filter((circle) => circle.people.every(({ here }) => here));
    expect(settled.length).toBeGreaterThan(4);
    for (const circle of settled) {
      expect(circle.people.length).toBeLessThanOrEqual(LARGEST_CIRCLE);
      for (const other of settled) {
        if (other !== circle) expect(distance(circle, other)).toBeGreaterThan(1.2);
      }
    }
    for (const { x, y } of people) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(ROOM.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(ROOM.depth);
    }
  });

  it("move between circles", async () => {
    await wait(40);
    const before = new Map(party.floor.people.map((person) => [person, person.circle]));
    await wait(60);
    expect(party.floor.people.some((person) => person.circle !== before.get(person))).toBe(true);
  });

  it("go home when the party shrinks", async () => {
    await wait(40);
    party.setCrowd(6);
    await wait(60);
    expect(party.floor.people).toHaveLength(6);
  });
});

describe("conversation", () => {
  it("is mostly one person at a time in each circle", async () => {
    await wait(80);
    const lines = crew.said.filter(({ hushed, circle }) => !hushed && circle !== undefined);
    const byCircle = Map.groupBy(lines, ({ circle }) => circle);
    let gaps = 0;
    let clashes = 0;
    for (const said of byCircle.values()) {
      // Murmurs and laughs are meant to land on top of somebody's line.
      const turns = said.filter(({ text }) => text.split(" ").length > 3);
      for (const [i, { at }] of turns.entries()) {
        if (i === 0) continue;
        gaps++;
        if (at - turns[i - 1].at < 0.5) clashes++;
      }
    }
    expect(gaps).toBeGreaterThan(40);
    expect(clashes / gaps).toBeLessThan(0.1);
  });

  it("goes on all over the room at once", async () => {
    await wait(50);
    const counts: number[] = [];
    for (let i = 0; i < 20; i++) {
      await wait(1);
      counts.push(talking());
    }
    expect(counts.reduce((a, b) => a + b, 0) / counts.length).toBeGreaterThan(5);
  });
});

describe("the noise", () => {
  it("is much louder with a crowd in, and so is everybody's voice", async () => {
    open({ crowd: 5 });
    await wait(60);
    const quiet = { noise: party.noise, voice: party.floor.people[0].level };
    open({ crowd: 30 });
    await wait(60);
    expect(party.noise).toBeGreaterThan(quiet.noise + 8);
    expect(party.floor.people[0].level).toBeGreaterThan(quiet.voice + 4);
  });
});

describe("a rumour", () => {
  it("starts with whoever's nearest and gets round the room, changing as it goes", async () => {
    await wait(40);
    const nearest = party.floor.here.toSorted(
      (a, b) => distance(a, party.you) - distance(b, party.you),
    )[0];
    expect(party.startRumour("the host has gone to bed")).toBe(nearest);
    await wait(150);
    const { tellings } = party.rumour;
    expect(tellings.length).toBeGreaterThan(4);
    expect(new Set(tellings.map(({ text }) => text)).size).toBeGreaterThan(3);
    for (const [i, { by, from }] of tellings.entries()) {
      if (i === 0) continue;
      const source = tellings[from!];
      expect([source.by, ...source.to]).toContain(by);
    }
  });

  it("will start by itself", async () => {
    await wait(60);
    expect(party.rumour.tellings.length).toBeGreaterThan(1);
    expect(party.rumour.tellings[0].by).toBe("Somebody");
  });
});

describe("the visitor", () => {
  it("is talked about, across the room, if they've given their name", async () => {
    open({ name: "Sam" });
    party.wandering = false;
    await wait(40);
    const named = crew.said.filter(({ text }) => /\bSam\b/.test(text));
    expect(named.length).toBeGreaterThan(1);
    expect(party.remarks.map(({ text }) => text)).toEqual(named.map(({ text }) => text));
    expect(named[0].lifts.length).toBeGreaterThan(0);
    expect(party.captions.length).toBeGreaterThan(0);
  });

  it("is never named if they haven't", async () => {
    await wait(60);
    expect(crew.said.some(({ text }) => /\{|undefined/.test(text))).toBe(false);
  });

  it("walks up to people gossiping about them, who change the subject", async () => {
    open({ name: "Sam" });
    party.wandering = false;
    let circle = party.floor.circles.find(({ chat }) => chat.topic === "gossip");
    for (let i = 0; i < 400 && !circle; i++) {
      await wait(0.2);
      circle = party.floor.circles.find(({ chat }) => chat.topic === "gossip" && chat.talk);
    }
    const heard = crew.said.length;
    Object.assign(party.you, { x: circle!.x, y: circle!.y });
    party.walkTo(circle!);
    await wait(3);
    expect(circle!.chat.topic).not.toBe("gossip");
    const since = crew.said.slice(heard).filter((said) => said.circle === circle!.id);
    const awkward = new Set(AWKWARD.map((line) => line.replaceAll("{you}", "Sam")));
    expect(since.some(({ text }) => awkward.has(text))).toBe(true);
  });

  it("drifts from circle to circle until they take a step themselves", async () => {
    await wait(30);
    const before = { ...party.you };
    await wait(40);
    expect(distance(before, party.you)).toBeGreaterThan(1);
    party.walkTo({ x: 2, y: 2 });
    await wait(12);
    expect(party.wandering).toBe(false);
    expect(distance({ x: 2, y: 2 }, party.you)).toBeLessThan(0.1);
  });

  it("can attend to one circle over the rest", async () => {
    await wait(40);
    const { circle } = party.floor.here[0];
    party.walkTo({ x: circle!.x, y: circle!.y + 1 });
    await wait(6);
    party.leaningIn = true;
    await wait(1.5);
    expect(crew.ear?.focus).toBeGreaterThan(0.95);
    expect(crew.ear?.circle).toBe(party.attended?.id);
    party.leaningIn = false;
    await wait(3);
    expect(crew.ear?.focus).toBeLessThan(0.05);
  });
});

describe("a toast", () => {
  it("quietens the room, says a few words and lets everybody get on with it", async () => {
    open({ name: "Sam" });
    await wait(50);
    const before = crew.said.length;
    const toast = party.tapGlass();
    expect(party.hushed).toBe(true);
    await wait(3.2);
    expect(talking()).toBeLessThan(2);
    expect(party.noise).toBeLessThan(55);
    for (let i = 0; i < 60 && party.hushed; i++) await wait(0.5);
    await toast;
    expect(party.hushed).toBe(false);

    const said = crew.said.slice(before).filter(({ circle }) => circle === undefined);
    expect(STRAGGLERS).toContain(said[0].text);
    expect(said[1].text).toMatch(/To Sam!$/);
    const cheers = said.slice(2);
    expect(cheers.length).toBeGreaterThan(10);
    expect(cheers.every(({ text }) => ["Sam!", "Cheers!"].includes(text))).toBe(true);
    expect(cheers.every(({ at }) => at > said[1].at + 1)).toBe(true);
    expect(crew.effects.filter(({ effect }) => effect === "tap")).toHaveLength(4);

    const after = crew.said.length;
    await wait(12);
    expect(crew.said.length).toBeGreaterThan(after + 5);
  });

  it("stops waiting if the party ends", async () => {
    await wait(30);
    const toast = party.tapGlass();
    await wait(1);
    party.end();
    await expect(toast).resolves.toBeUndefined();
  });
});

describe("with the language model", () => {
  const scenes = new Map<number, Scene>();

  /** Writes every scene in full, a moment after it's asked for. */
  function improvise(text: (scene: Scene, turn: number) => string) {
    for (const [id, scene] of scenes) {
      const lines = scene.turns.map(({ speaker }, turn) => ({
        scene: id,
        turn,
        speaker,
        text: text(scene, turn),
      }));
      scenes.delete(id);
      party.receive(lines, [id]);
    }
  }

  beforeEach(() => {
    scenes.clear();
    crew.writer = { add: (scene) => scenes.set(scene.id, scene), drop: (id) => scenes.delete(id) };
  });

  it("asks for each circle's next scene and says what comes back", async () => {
    for (let i = 0; i < 200; i++) {
      improvise((_, turn) => `This is improvised line ${turn}.`);
      await wait(0.2);
    }
    const improvised = crew.said.filter(({ text }) => text.includes("improvised"));
    expect(improvised.length / crew.said.length).toBeGreaterThan(0.6);
  });

  it("passes on the rumour as the model tells it", async () => {
    party.startRumour("the cheese is from the moon");
    for (let i = 0; i < 300 && party.rumour.tellings.length < 3; i++) {
      improvise(({ turns, prompt }, turn) =>
        prompt.includes("gets it wrong") && turn === 0
          ? `${turns[0].opening} the moon is made of Hal.`
          : "Really.",
      );
      await wait(0.2);
      if (i === 60) party.startRumour("the cheese is from the moon");
    }
    expect(party.rumour.tellings.slice(1).map(({ text }) => text)).toContain(
      "the moon is made of Hal",
    );
  });

  it("goes back to the script if the model is slow, or goes away", async () => {
    await wait(20);
    expect(crew.said.length).toBeGreaterThan(10);
    crew.writer = undefined;
    party.writerLost();
    const before = crew.said.length;
    await wait(20);
    expect(crew.said.length).toBeGreaterThan(before + 20);
  });
});

it("strikes the same pose every time for the door", async () => {
  const [once, again] = [await rehearse(ROOM), await rehearse(ROOM)];
  const poses = [once, again].map(({ floor }) =>
    floor.people.map(({ guest, x, y }) => [guest.name, x.toFixed(3), y.toFixed(3)]),
  );
  expect(poses[0]).toEqual(poses[1]);
  expect(once.floor.people.length).toBeGreaterThan(15);
});
