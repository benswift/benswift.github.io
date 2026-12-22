import { describe, expect, it } from "vitest";
import { mulberry32 } from "../../../wall";
import { MAX_SLOTS } from "./kernels";
import type { Shortlist, Slot } from "./model";
import type { Tokenizer } from "./tokenizer";
import { type Line, PARTY_STYLE, sample, type Scene, tidy, Writer } from "./writer";

// A tokenizer with a token for every character.
const tokenizer: Tokenizer = {
  size: 256,
  encode: (text) => Array.from(text, (char) => char.charCodeAt(0)),
  decode: (ids) => String.fromCharCode(...ids),
  isSpecial: (id) => id === 0,
};

const PREFIX = 10;

/** A model that always wants to say the same thing, then stop. */
function parrot(phrase: string, { rows = 4, own = 600 } = {}) {
  const said = new Map<number, number>();
  const passes: Slot[][] = [];
  const fed = Array.from<string>({ length: rows }).fill("");
  return {
    passes,
    fed,
    model: {
      shape: { rows, prefix: PREFIX, own },
      rewind: (row: number) => {
        fed[row] = "";
        said.set(row, 0);
      },
      run: async (slots: readonly Slot[]): Promise<Shortlist[]> => {
        passes.push([...slots]);
        for (const { token, row } of slots) fed[row] += String.fromCharCode(token);
        return slots.flatMap(({ row, want }) => {
          if (!want) return [];
          const at = said.get(row) ?? 0;
          said.set(row, (at + 1) % (phrase.length + 1));
          const next = at < phrase.length ? phrase.charCodeAt(at) : 10;
          return [{ ids: Uint32Array.of(next, 0), logits: Float32Array.of(9, 20) }];
        });
      },
    },
  };
}

async function write(writer: Writer): Promise<{ lines: Line[]; done: number[] }> {
  const all: { lines: Line[]; done: number[] } = { lines: [], done: [] };
  while (writer.busy) {
    const { lines, done } = await writer.step();
    all.lines.push(...lines);
    all.done.push(...done);
  }
  return all;
}

const scene = (id: number, speakers: string, prompt = "Go: "): Scene => ({
  id,
  prompt,
  turns: Array.from(speakers, (speaker) => ({ speaker })),
});

describe("Writer", () => {
  it("gives each line to the speaker whose turn it is", async () => {
    const writer = new Writer(parrot(" hello there").model, tokenizer);
    writer.add(scene(7, "ABA"));
    const { lines, done } = await write(writer);
    expect(lines.map(({ speaker, turn }) => [speaker, turn])).toEqual([
      ["A", 0],
      ["B", 1],
      ["A", 2],
    ]);
    expect(lines[0]).toMatchObject({ scene: 7, text: "hello there." });
    expect(done).toEqual([7]);
  });

  it("feeds the model the prompt, then the script so far with everyone's names", async () => {
    const { model, fed } = parrot(" hi");
    const writer = new Writer(model, tokenizer);
    writer.add(scene(1, "AB"));
    await write(writer);
    expect(fed[0]).toBe("Go: A: hi\nB: hi");
  });

  it("says a complete line at once, and has the model carry on from an opening", async () => {
    const writer = new Writer(parrot(" indeed").model, tokenizer);
    writer.add({
      id: 1,
      prompt: "",
      turns: [
        { speaker: "A", opening: "Is this your olive?", complete: true },
        { speaker: "B", opening: "Not olive," },
      ],
    });
    const first = await writer.step();
    expect(first.lines.map(({ text }) => text)).toEqual(["Is this your olive?"]);
    const { lines } = await write(writer);
    expect(lines.map(({ text }) => text)).toEqual(["Not olive, indeed."]);
  });

  it("writes several scenes in the same pass, and queues the rest", async () => {
    const { model, passes } = parrot(" yes", { rows: 2 });
    const writer = new Writer(model, tokenizer);
    for (const id of [1, 2, 3]) writer.add(scene(id, "AB"));
    const { done } = await write(writer);
    expect(new Set(done)).toEqual(new Set([1, 2, 3]));
    expect(passes.some((slots) => new Set(slots.map(({ row }) => row)).size === 2)).toBe(true);
  });

  it("splits long prompts over passes without holding up scenes under way", async () => {
    const { model, passes } = parrot(" la la la la la la");
    const writer = new Writer(model, tokenizer);
    writer.add(scene(1, "ABAB"));
    await writer.step();
    writer.add(scene(2, "AB", "x".repeat(200)));
    await write(writer);
    for (const slots of passes) {
      expect(slots.length).toBeLessThanOrEqual(MAX_SLOTS);
      // Each row's slots are together and in order.
      for (const [i, { row, pos }] of slots.entries()) {
        const next = slots[i + 1];
        if (next?.row === row) expect(next.pos).toBe(pos + 1);
        else expect(slots.slice(i + 1).some((slot) => slot.row === row)).toBe(false);
      }
    }
    const reading = passes.filter((slots) =>
      slots.some(({ token, row }) => row === 1 && token === 120),
    );
    expect(reading.length).toBeGreaterThan(2);
    expect(reading.every((slots) => slots.some(({ row }) => row === 0))).toBe(true);
  });

  it("stops a scene that runs out of room", async () => {
    const writer = new Writer(parrot(" on and on", { own: 120 }).model, tokenizer);
    writer.add(scene(1, "ABABABABABAB"));
    const { lines, done } = await write(writer);
    expect(done).toEqual([1]);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.length).toBeLessThan(12);
  });

  it("forgets a scene that's dropped", async () => {
    const writer = new Writer(parrot(" hm").model, tokenizer);
    writer.add(scene(1, "AB"));
    await writer.step();
    writer.drop(1);
    expect(writer.busy).toBe(false);
  });
});

describe("sample", () => {
  const list = { ids: Uint32Array.of(1, 2, 3), logits: Float32Array.of(5, 4.9, 1) };
  const nothing = new Set<number>();
  const allowed = new Uint8Array(4).fill(1);
  const picks = (constraints: Partial<Parameters<typeof sample>[1]>) => {
    const random = mulberry32(5);
    const all = { allowed, used: nothing, avoid: nothing, never: nothing, ...constraints };
    return new Set(Array.from({ length: 200 }, () => sample(list, all, PARTY_STYLE, random)));
  };

  it("picks among the likely tokens and leaves out the unlikely", () => {
    expect(picks({})).toEqual(new Set([1, 2]));
  });

  it("never says what it mustn't", () => {
    expect(picks({ never: new Set([1]) })).toEqual(new Set([2]));
    expect(picks({ allowed: Uint8Array.of(1, 0, 0, 1) })).toEqual(new Set([3]));
  });

  it("says what it should avoid only when nothing else will do", () => {
    expect(picks({ avoid: new Set([1]) })).toEqual(new Set([2]));
    expect(picks({ avoid: new Set([1]), never: new Set([2, 3]) })).toEqual(new Set([1]));
  });
});

describe("tidy", () => {
  it.each([
    [" Hello  there ,you", "Hello there,you."],
    [", the band is late", "the band is late."],
    ["It’s mine!!", "It's mine!!"],
    ["It was called 'The Savior", "It was called The Savior."],
    ["...", ""],
    ["I left. Then I went back to the shop and", "I left. Then I went back to the shop and."],
    ["It's been a long day.’\n", "It's been a long day."],
    ["Is it? -", "Is it?"],
    ["I left the shop at nine and walked home. Then I", "I left the shop at nine and walked home."],
  ])("%j becomes %j", (raw, said) => {
    expect(tidy(raw)).toBe(said);
  });
});
