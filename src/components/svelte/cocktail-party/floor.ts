// The people at the party, the circles they stand in, and how they drift from
// one to another.

import { distance, type Place, QUIET_VOICE, type Room } from "./acoustics";
import { type Chat, makeChat, type Talk } from "./chat";
import type { Guest } from "./guests";
import { Ripples } from "./picture/ripples";
import {
  capacity,
  circleRadius,
  clearSpot,
  doorway,
  inside,
  LARGEST_CIRCLE,
  placesAround,
  spreadOut,
  walk,
} from "./room";

export interface Person extends Place {
  readonly id: number;
  readonly guest: Guest;
  readonly ink: number;
  readonly ripples: Ripples;
  goal: Place;
  circle: Circle | undefined;
  // Whether they've reached their circle, and not just set off for it.
  here: boolean;
  leaving: boolean;
  // How loudly they're talking, or would be.
  level: number;
  talk: Talk | undefined;
  // The version of the rumour they'd pass on.
  heard: { rumour: number; telling: number } | undefined;
}

export interface Circle extends Place {
  readonly id: number;
  people: Person[];
  readonly turn: number;
  readonly chat: Chat;
}

// Close enough to join in.
const ARRIVED_METRES = 0.35;
// The size circles tend towards.
const USUAL_CIRCLE = 2.8;
// How often somebody with itchy feet starts a circle instead of joining one.
const BREAKAWAY = 0.35;

export class Floor {
  room: Room;
  people: Person[] = [];
  circles: Circle[] = [];
  readonly #random: () => number;
  readonly #inks: number;
  #ids = 0;

  /** Guests are given one of `inks` inks, from 1 up. */
  constructor(room: Room, inks: number, random: () => number) {
    this.room = room;
    this.#inks = inks;
    this.#random = random;
  }

  /** A new size of room, with everybody in the same place in it. */
  resize(room: Room): void {
    const scale = { x: room.width / this.room.width, y: room.depth / this.room.depth };
    this.room = room;
    for (const place of [...this.circles, ...this.people]) {
      place.x *= scale.x;
      place.y *= scale.y;
    }
  }

  get here(): Person[] {
    return this.people.filter((person) => person.here && person.circle);
  }

  /** Somebody turns up at the door, or `already` in the room when it opens. */
  arrive(guest: Guest, already = false): Person {
    const door = doorway(this.room);
    const person: Person = {
      ...door,
      id: this.#ids,
      guest,
      ink: 1 + (this.#ids % this.#inks),
      ripples: new Ripples(),
      goal: door,
      circle: undefined,
      here: false,
      leaving: false,
      level: QUIET_VOICE,
      talk: undefined,
      heard: undefined,
    };
    this.#ids++;
    this.people.push(person);
    const { circle, index } = this.#join(person, this.#company());
    if (already) {
      Object.assign(person, placesAround(circle, index + 1, circle.turn)[index]);
    }
    return person;
  }

  /** Sends somebody home. */
  seeOut(person: Person): void {
    this.#part(person);
    person.leaving = true;
  }

  #part(person: Person) {
    const { circle } = person;
    if (circle) circle.people = circle.people.filter((other) => other !== person);
    person.circle = undefined;
    person.here = false;
  }

  #join(person: Person, circle: Circle): { circle: Circle; index: number } {
    this.#part(person);
    person.circle = circle;
    circle.people.push(person);
    return { circle, index: circle.people.length - 1 };
  }

  #newCircle(): Circle {
    const spot = clearSpot(this.room, this.circles, this.#random);
    const circle: Circle = {
      ...spot,
      id: this.#ids++,
      people: [],
      turn: (this.#random() - 0.5) * 0.9,
      chat: makeChat(),
    };
    this.circles.push(circle);
    return circle;
  }

  /** Whether there are enough people, and enough floor, for another circle. */
  #roomForAnother(): boolean {
    const wanted = Math.max(2, Math.round(this.people.length / USUAL_CIRCLE));
    return this.circles.length < Math.min(wanted, capacity(this.room));
  }

  /** The circle that could most do with another person, or a new one. */
  #company(): Circle {
    const lonely = this.circles.find((circle) => circle.people.length === 1);
    if (lonely) return lonely;
    if (this.#roomForAnother()) return this.#newCircle();
    return this.circles.toSorted((a, b) => a.people.length - b.people.length)[0];
  }

  /**
   * Moves one person to another circle. `pull` says how much somebody wants
   * to go, and `welcome` how much a circle appeals to them.
   */
  mingle(
    pull: (person: Person) => number,
    welcome: (person: Person, circle: Circle) => number,
  ): Person | undefined {
    const free = this.here.filter((person) => !person.talk);
    // It's rude to leave somebody standing on their own, but it happens.
    const spare = (person: Person) => (person.circle!.people.length > 2 ? 1 : 0.25);
    const person = this.#weighted(free, (one) => pull(one) * spare(one));
    if (!person) return undefined;
    const companion = this.#weighted(
      free.filter((other) => other !== person && other.circle!.people.length > 2),
      (other) => 1 / (0.5 + distance(person, other)),
    );
    if (companion && this.#roomForAnother() && this.#random() < BREAKAWAY) {
      const apart = this.#newCircle();
      this.#join(person, apart);
      this.#join(companion, apart);
      return person;
    }
    const open = this.circles.filter(
      (circle) => circle !== person.circle && circle.people.length < LARGEST_CIRCLE,
    );
    const to = this.#weighted(open, (circle) => welcome(person, circle) / distance(person, circle));
    if (to) this.#join(person, to);
    return to && person;
  }

  #weighted<T>(items: readonly T[], weight: (item: T) => number): T | undefined {
    const weights = items.map((item) => Math.max(0, weight(item)));
    let left = this.#random() * weights.reduce((a, b) => a + b, 0);
    return items.find((_, i) => (left -= weights[i]) < 0);
  }

  /** Lets time pass, and returns whoever has just reached their circle. */
  step(elapsed: number): Person[] {
    // Nobody stands on their own for long, and a big circle splits.
    for (const circle of this.circles) {
      const [first, ...others] = circle.people;
      if (first && others.length === 0 && first.here && this.circles.length > 1) {
        this.#join(first, this.#nearestOpen(circle));
      } else if (others.length >= LARGEST_CIRCLE) {
        const apart = this.#newCircle();
        for (const person of others.slice(-2)) this.#join(person, apart);
      }
    }
    this.circles = this.circles.filter((circle) => circle.people.length > 0);

    for (const [i, place] of spreadOut(this.circles, this.room, elapsed).entries()) {
      Object.assign(this.circles[i], place);
    }
    const joined: Person[] = [];
    for (const circle of this.circles) {
      const places = placesAround(circle, circle.people.length, circle.turn);
      for (const [i, person] of circle.people.entries()) {
        person.goal = inside(places[i], this.room, 0.35);
        if (person.here || distance(person, person.goal) > ARRIVED_METRES) continue;
        person.here = true;
        joined.push(person);
      }
    }
    for (const person of this.people) {
      if (person.leaving) person.goal = doorway(this.room);
      Object.assign(person, walk(person, person.goal, elapsed));
    }
    this.people = this.people.filter(
      (person) => !person.leaving || distance(person, person.goal) > ARRIVED_METRES,
    );
    return joined;
  }

  #nearestOpen(from: Circle): Circle {
    const others = this.circles.filter((circle) => circle !== from && circle.people.length > 0);
    const open = others.filter((circle) => circle.people.length < LARGEST_CIRCLE);
    return (open.length > 0 ? open : others).toSorted(
      (a, b) => distance(from, a) - distance(from, b),
    )[0];
  }

  /** The circle nearest a place, if it's within earshot. */
  nearest(place: Place, within = 4): Circle | undefined {
    return this.circles
      .filter((circle) => distance(place, circle) - circleRadius(circle.people.length) < within)
      .toSorted((a, b) => distance(place, a) - distance(place, b))[0];
  }
}
