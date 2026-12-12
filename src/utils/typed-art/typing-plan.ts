/** One row of the grid being typed, or deleted, across some of its cells. */
export interface RowTyping {
  row: number;
  // From column `from` up to, not including, `to`.
  from: number;
  to: number;
  // Where in that span the typing starts.
  origin: "left" | "right" | "centre";
  delay: number;
  duration: number;
}

/**
 * The ways a picture is typed, one picked at random for each picture:
 *
 * - typists: five typists at once, each working down a band of rows
 * - shuttle: two print heads working down the page, typing one row left to
 *   right and the next right to left
 * - scatter: the rows in no order at all
 * - bloom: from the middle row outwards, each row from its middle outwards
 * - interlace: every fourth row, then every other row, then the rest
 * - scan: one line at a time, from top to bottom
 */
export const TYPING_STYLES = [
  "typists",
  "shuttle",
  "scatter",
  "bloom",
  "interlace",
  "scan",
] as const;
export type TypingStyle = (typeof TYPING_STYLES)[number];

// How far into the pass the last typist or print head may start.
const START_SPREAD = 0.18;

type Row = Omit<RowTyping, "delay" | "origin">;
type Start = Pick<RowTyping, "delay" | "origin">;

/**
 * Rows shared out among `heads` bands of uneven size, each band worked from
 * the top down, the next row starting when `overlap` of the last is done.
 */
function banded(
  rows: Row[],
  total: number,
  random: () => number,
  heads: number,
  overlap: number,
  shuttle: boolean,
): Start[] {
  // Vary the boundaries without letting several heads bunch up at one end.
  const count = Math.min(heads, rows.length);
  const size = rows.length / count;
  const bands = Array.from({ length: count }, (_, i) =>
    i === 0 ? 0 : Math.round(i * size + (random() - 0.5) * Math.floor(size / 2)),
  );
  const starts: Start[] = [];
  bands.forEach((first, band) => {
    let delay = random() * START_SPREAD * total;
    rows.slice(first, bands[band + 1] ?? rows.length).forEach((row, i) => {
      starts.push({ delay, origin: shuttle && i % 2 === 1 ? "right" : "left" });
      delay += row.duration * overlap * (0.7 + random() * 0.6);
    });
  });
  return starts;
}

export function pickStyle(
  previous: string | null,
  forced: string | null,
  random: () => number,
): TypingStyle {
  const override = TYPING_STYLES.find((name) => name === forced);
  if (override) return override;
  const others = TYPING_STYLES.filter((name) => name !== previous);
  return others[Math.floor(random() * others.length)];
}

export function schedule(
  rows: Row[],
  total: number,
  style: TypingStyle,
  random: () => number,
): RowTyping[] {
  if (rows.length === 0) return [];
  if (style === "scan") {
    const duration = total / rows.length;
    return rows.map((row, i) => ({ ...row, origin: "left", delay: i * duration, duration }));
  }
  if (style === "interlace") {
    return rows.map((row, i) => {
      const [start, spread, length] =
        i % 4 === 0 ? [0, 0.06, 0.08] : i % 2 === 0 ? [0.11, 0.24, 0.12] : [0.34, 0.48, 0.15];
      const delay = total * (start + (spread * i) / rows.length + random() * 0.025);
      return { ...row, origin: "left", delay, duration: total * length };
    });
  }
  const middle = (rows.length - 1) / 2;
  const starts: Start[] =
    style === "typists"
      ? banded(rows, total, random, 5, 0.45, false)
      : style === "shuttle"
        ? banded(rows, total, random, 2, 0.8, true)
        : style === "scatter"
          ? rows.map(() => ({ delay: random(), origin: random() < 0.5 ? "left" : "right" }))
          : rows.map((_, i) => ({
              delay: Math.abs(i - middle) + random() * 0.8,
              origin: "centre",
            }));

  // Stretch or squeeze the starts so the last row finishes on time.
  const latest = Math.max(...starts.map((start) => start.delay));
  const room = Math.max(0, total - Math.max(...rows.map((row) => row.duration)));
  const scale = latest === 0 ? 0 : room / latest;
  return rows.map((row, i) => ({ ...row, ...starts[i], delay: starts[i].delay * scale }));
}
