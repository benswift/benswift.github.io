// LFM2.5's byte-level BPE tokenizer, from a Hugging Face tokenizer.json.

export interface TokenizerJson {
  model: { vocab: Record<string, number>; merges: readonly (string | [string, string])[] };
  added_tokens: readonly { id: number; content: string }[];
}

export interface Tokenizer {
  readonly size: number;
  /** Token ids for some text. Special tokens in it become single ids. */
  encode: (text: string) => number[];
  decode: (ids: readonly number[]) => string;
  isSpecial: (id: number) => boolean;
}

// GPT-2's printable stand-in for each byte.
const isPrintable = (b: number) =>
  (b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255);
const BYTE_CHARS: readonly string[] = (() => {
  let spare = 256;
  return Array.from({ length: 256 }, (_, b) => String.fromCharCode(isPrintable(b) ? b : spare++));
})();
const CHAR_BYTES = new Map(BYTE_CHARS.map((char, byte) => [char, byte]));

const WORDS =
  /'(?:[sS]|[tT]|[rR][eE]|[vV][eE]|[mM]|[lL][lL]|[dD])|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}{1,3}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;

export function makeTokenizer({ model, added_tokens }: TokenizerJson): Tokenizer {
  const ids = new Map(Object.entries(model.vocab));
  const tokens = new Map(Array.from(ids, ([token, id]) => [id, token]));
  const ranks = new Map(
    model.merges.map((pair, i) => [typeof pair === "string" ? pair : pair.join(" "), i]),
  );
  const specials = new Map(added_tokens.map(({ content, id }) => [content, id]));
  const specialIds = new Set(specials.values());
  const splitter = new RegExp(
    `(${Array.from(specials.keys(), (token) => RegExp.escape(token)).join("|")})`,
  );
  const toBytes = new TextEncoder();
  const fromBytes = new TextDecoder();

  /** Joins the pair of neighbours with the lowest rank until none is left to join. */
  function merge(word: string): string[] {
    let parts = word.split("");
    for (;;) {
      let best = Infinity;
      let at = -1;
      for (let i = 0; i + 1 < parts.length; i++) {
        const rank = ranks.get(`${parts[i]} ${parts[i + 1]}`);
        if (rank !== undefined && rank < best) {
          best = rank;
          at = i;
        }
      }
      if (at < 0) return parts;
      parts = parts.toSpliced(at, 2, parts[at] + parts[at + 1]);
    }
  }

  const encodeText = (text: string) =>
    [...text.matchAll(WORDS)].flatMap(([word]) => {
      const chars = Array.from(toBytes.encode(word), (byte) => BYTE_CHARS[byte]).join("");
      return merge(chars).map((token) => {
        const id = ids.get(token);
        if (id === undefined) throw new Error(`No token for ${JSON.stringify(token)}`);
        return id;
      });
    });

  return {
    size: ids.size,
    encode: (text) =>
      text.split(splitter).flatMap((piece) => {
        const special = specials.get(piece);
        return special === undefined ? encodeText(piece) : [special];
      }),
    decode: (list) =>
      fromBytes.decode(
        Uint8Array.from(
          list
            .filter((id) => !specialIds.has(id))
            .flatMap((id) =>
              Array.from(tokens.get(id) ?? "", (char) => CHAR_BYTES.get(char) ?? 63),
            ),
        ),
      ),
    isSpecial: (id) => specialIds.has(id),
  };
}
