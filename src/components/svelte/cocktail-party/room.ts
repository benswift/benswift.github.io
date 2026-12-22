// Where people stand. Pure functions over positions in metres.

import { distance, type Place, type Room } from "./acoustics";

type Random = () => number;

/** People need about this much floor for each conversation. */
const FLOOR_PER_CIRCLE = 8.5;
/** Conversations of more than four split in two (Dunbar, Duncan and Nettle, 1995). */
export const LARGEST_CIRCLE = 4;

const WALKING_PACE = 1.25;
const WALL = 1.15;

/** The most conversations a room has space for. */
export function capacity({ width, depth }: Room): number {
  return Math.max(2, Math.floor((width * depth) / FLOOR_PER_CIRCLE));
}

export const doorway = ({ width, depth }: Room): Place => ({ x: width * 0.5, y: depth - 0.3 });

export function inside({ x, y }: Place, { width, depth }: Room, margin = WALL): Place {
  return {
    x: Math.min(width - margin, Math.max(margin, x)),
    y: Math.min(depth - margin, Math.max(margin, y)),
  };
}

/** A clear bit of floor: the best of a few places picked at random. */
export function clearSpot(room: Room, others: readonly Place[], random: Random): Place {
  let best: Place = { x: room.width / 2, y: room.depth / 2 };
  if (others.length === 0) return best;
  let space = -1;
  for (let i = 0; i < 24; i++) {
    const place = inside({ x: random() * room.width, y: random() * room.depth }, room);
    const nearest = Math.min(...others.map((other) => distance(place, other)));
    if (nearest > space) {
      space = nearest;
      best = place;
    }
  }
  return best;
}

/** How far from the middle of their circle this many people stand. */
export const circleRadius = (people: number) => 0.55 + 0.09 * people;

/**
 * Places around a circle, evenly spaced. Name tags are wide and short, so a
 * pair stands side by side and nobody is quite behind anybody else.
 */
export function placesAround(centre: Place, people: number, turn: number): Place[] {
  const radius = circleRadius(people);
  return Array.from({ length: people }, (_, i) => {
    const angle = turn + (2 * Math.PI * i) / people;
    return {
      x: centre.x + radius * 1.15 * Math.cos(angle),
      y: centre.y + radius * Math.sin(angle),
    };
  });
}

/** Drifts circles that are too close together apart, and keeps them off the walls. */
export function spreadOut(centres: readonly Place[], room: Room, elapsed: number): Place[] {
  const wanted = Math.min(3.4, 0.95 * Math.sqrt((room.width * room.depth) / centres.length));
  return centres.map((centre, i) => {
    let { x, y } = centre;
    for (const [j, other] of centres.entries()) {
      const gap = distance(centre, other);
      if (i === j || gap >= wanted) continue;
      const push = ((wanted - gap) / wanted) * 0.7 * elapsed;
      const away =
        gap > 0.01 ? { x: (x - other.x) / gap, y: (y - other.y) / gap } : { x: i - j, y: 0 };
      x += away.x * push;
      y += away.y * push;
    }
    return inside({ x, y }, room);
  });
}

/** One step towards a goal, slowing down on arrival. */
export function walk(from: Place, to: Place, elapsed: number, pace = WALKING_PACE): Place {
  const left = distance(from, to);
  if (left < 0.01) return { x: to.x, y: to.y };
  const step = Math.min(left, Math.min(pace, 0.25 + left * 2.2) * elapsed);
  return {
    x: from.x + ((to.x - from.x) * step) / left,
    y: from.y + ((to.y - from.y) * step) / left,
  };
}
