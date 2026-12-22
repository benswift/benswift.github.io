import { expect, it } from "vitest";
import { makeTokenizer } from "./tokenizer";

// "Ġ" is how a byte-level vocabulary writes a leading space.
const pieces = [
  "h",
  "e",
  "l",
  "o",
  "Ġ",
  "he",
  "ll",
  "hell",
  "hello",
  "Ġh",
  "Ġhello",
  "Ã",
  "©",
  "Ċ",
];
const tokenizer = makeTokenizer({
  model: {
    vocab: Object.fromEntries(pieces.map((piece, id) => [piece, id])),
    merges: ["h e", "l l", ["he", "ll"], "hell o", "Ġ hello"],
  },
  added_tokens: [{ id: 99, content: "<|end|>" }],
});
const ids = (...tokens: string[]) => tokens.map((token) => pieces.indexOf(token));

it("joins the pairs it was trained to, best first", () => {
  expect(tokenizer.encode("hello hello")).toEqual(ids("hello", "Ġhello"));
  expect(tokenizer.encode("hell")).toEqual(ids("hell"));
});

it("keeps special tokens whole and out of the text", () => {
  expect(tokenizer.encode("he<|end|>")).toEqual([...ids("he"), 99]);
  expect(tokenizer.decode([...ids("he"), 99])).toBe("he");
  expect(tokenizer.isSpecial(99)).toBe(true);
});

it("goes through bytes, so any letter survives the trip", () => {
  expect(tokenizer.encode("é")).toEqual(ids("Ã", "©"));
  expect(tokenizer.decode(tokenizer.encode("hello\né"))).toBe("hello\né");
});
