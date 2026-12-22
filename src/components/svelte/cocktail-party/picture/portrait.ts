// The party as a sheet of text: who's where, and what they've been saying.

import type { Place, Room } from "../acoustics";
import type { Party } from "../party";
import { CELL_ASPECT, printable, SCALE, setSheet, type Sheet, type Tag } from "./sheet";

const { cellsPerMetre } = SCALE;
const TALKING = 15;
const LISTENING = 7;
const FURNITURE = 5;

/** The size of room that fits a sheet. */
export const roomFor = (cols: number, rows: number): Room => ({
  width: cols / cellsPerMetre,
  depth: (rows * CELL_ASPECT) / cellsPerMetre,
});

const cell = ({ x, y }: Place) => ({
  col: x * cellsPerMetre,
  row: (y * cellsPerMetre) / CELL_ASPECT,
});

export function portray(party: Party, sheet: Sheet, showYou: boolean): void {
  const { people, room } = party.floor;
  const tags: Tag[] = [];
  // Whoever's first stays put, and everybody else makes room for them.
  if (showYou) {
    const name = printable(party.you.name) || "you";
    tags.push({ text: ` ${name} `, ...cell(party.you), ink: 0, tone: TALKING, reversed: true });
  }
  for (const person of people) {
    tags.push({
      text: ` ${person.guest.name} `,
      ...cell(person),
      ink: person.ink,
      tone: person.talk ? TALKING : LISTENING,
      reversed: true,
    });
  }
  tags.push(
    { text: "music", ...cell({ x: 0.5, y: 0 }), ink: 0, tone: FURNITURE },
    { text: "bar", ...cell({ x: room.width - 0.4, y: 0 }), ink: 0, tone: FURNITURE },
    { text: "door", ...cell({ x: room.width / 2, y: room.depth }), ink: 0, tone: FURNITURE },
  );
  const sources = people.map((person) => ({
    ...cell(person),
    ink: person.ink,
    ripples: person.ripples,
    margin: party.margin(person),
  }));
  setSheet(sheet, sources, tags);
}
