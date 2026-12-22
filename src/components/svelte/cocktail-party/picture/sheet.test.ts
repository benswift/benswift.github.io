import { describe, expect, it } from "vitest";
import { Ripples } from "./ripples";
import { makeSheet, printable, setSheet, type Sheet, type Source } from "./sheet";

const COLS = 121;
const ROWS = 41;

const row = ({ chars, cols }: Sheet, y: number) =>
  String.fromCharCode(...chars.subarray(y * cols, (y + 1) * cols)).replaceAll("·", " ");

function speaker(words: string, options: Partial<Source> = {}): Source {
  const ripples = new Ripples();
  for (const text of words.split(" ")) {
    ripples.begin({ text, loudness: 0, carry: 0 });
    ripples.finish();
  }
  return { col: 60, row: 20, ink: 1, ripples, margin: 0, ...options };
}

const inkUsed = ({ tones }: Sheet) => tones.reduce((sum, tone) => sum + (tone > 1 ? 1 : 0), 0);

const nameTag = (name: string, col: number, y: number) => ({
  text: ` ${name} `,
  col,
  row: y,
  ink: 1,
  tone: 15,
  reversed: true,
});

describe("Ripples", () => {
  it("keeps the latest word nearest and moves the rest outwards", () => {
    const { ripples } = speaker("one two");
    expect(ripples.word(ripples.at(1)).text).toBe("two");
    expect(ripples.word(ripples.at(5)).text).toBe("one");
    ripples.rest(1);
    expect(ripples.at(1)).toBe(-1);
    expect(ripples.word(ripples.at(16)).text).toBe("two");
  });

  it("gives a word all its letters' room however little of it has been timed", () => {
    const ripples = new Ripples();
    ripples.begin({ text: "goblin", loudness: 0, carry: 0 });
    ripples.say(0.2);
    ripples.begin({ text: "no", loudness: 0, carry: 0 });
    ripples.say(1);
    expect(ripples.head).toBeCloseTo("goblin no ".length);
  });
});

describe("setSheet", () => {
  it("reads from left to right on the way in, in whole words", () => {
    const sheet = makeSheet(COLS, ROWS);
    setSheet(sheet, [speaker("the cheese came from the moon", { margin: 12 })], []);
    const across = row(sheet, 20);
    expect(across.slice(0, 60).trim().split(/\s+/)).toEqual([
      "the",
      "cheese",
      "came",
      "from",
      "the",
      "moon",
    ]);
    const words = new Set("the cheese came from the moon".split(" "));
    for (let y = 0; y < ROWS; y++) {
      for (const word of row(sheet, y).split(/\s+/).filter(Boolean)) expect(words).toContain(word);
    }
  });

  it("carries less far as the room gets louder", () => {
    const reach = [12, 0, -8].map((margin) => {
      const sheet = makeSheet(COLS, ROWS);
      setSheet(sheet, [speaker("shouting ".repeat(20).trim(), { margin })], []);
      return inkUsed(sheet);
    });
    expect(reach[0]).toBeGreaterThan(reach[1] * 1.5);
    expect(reach[1]).toBeGreaterThan(reach[2] * 1.5);
  });

  it("lets the louder of two voices have the space", () => {
    const sheet = makeSheet(COLS, ROWS);
    const quiet = speaker("quiet ".repeat(12).trim(), { col: 50, margin: -4 });
    const loud = speaker("loud ".repeat(12).trim(), { col: 70, margin: 8, ink: 2 });
    setSheet(sheet, [quiet, loud], []);
    const text = Array.from({ length: ROWS }, (_, y) => row(sheet, y)).join(" ");
    expect(text.match(/loud/g)!.length).toBeGreaterThan(3 * (text.match(/quiet/g)?.length ?? 0));
  });

  it("keeps name tags clear of the words, and on the page", () => {
    const sheet = makeSheet(COLS, ROWS);
    setSheet(
      sheet,
      [speaker("words words words words", { margin: 10 })],
      [
        { text: " Hal ", col: 60, row: 20, ink: 3, tone: 15, reversed: true },
        { text: " Desmond ", col: COLS + 5, row: -3, ink: 4, tone: 7, reversed: true },
      ],
    );
    expect(row(sheet, 20)).toMatch(/\sHal\s/);
    expect(row(sheet, 0).trimEnd().endsWith("Desmond")).toBe(true);
    expect(sheet.reversed.filter(Boolean)).toHaveLength(" Hal ".length + " Desmond ".length + 3);
  });

  it("finds room for everybody's name, and leaves out a label that's in the way", () => {
    const sheet = makeSheet(COLS, ROWS);
    setSheet(
      sheet,
      [],
      [
        nameTag("Ben", 60, 20),
        nameTag("Hal", 62, 20.3),
        nameTag("Dot", 58, 19.8),
        { text: "door", col: 60, row: 20, ink: 0, tone: 5 },
      ],
    );
    expect([19, 20, 21].map((y) => /[A-Z][a-z]+/.exec(row(sheet, y))?.[0])).toEqual([
      "Dot",
      "Ben",
      "Hal",
    ]);
    expect(Array.from({ length: ROWS }, (_, y) => row(sheet, y)).join("")).not.toContain("door");
  });
});

it.each([
  ["Zoë", "Zoë"],
  ["Ana Šimić", "Ana Simic"],
  ["李", "·"],
])("prints %j as %j", (name, printed) => {
  expect(printable(name)).toBe(printed);
});
