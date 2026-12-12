import { describe, expect, it } from "vitest";
import { TYPING_STYLES } from "../../utils/typed-art/typing-plan";
import {
  BLANK,
  blankCodes,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  clearBoxes,
  decodeRuns,
  encodeRuns,
  ERASE,
  GRID_COLS,
  GRID_ROWS,
  gridRowsHtml,
  inkCodes,
  isStencil,
  placeCodes,
  SAMPLES_X,
  SAMPLES_Y,
  twoInks,
  TYPE,
  typingPlan,
} from "./tone-map";

const COLS = 12;
const ROWS = 8;
const WIDTH = COLS * SAMPLES_X;
const HEIGHT = ROWS * SAMPLES_Y;

/** A black picture with `paint` choosing a colour for some samples. */
function picture(paint: (x: number, y: number) => [number, number, number] | null): Uint8Array {
  const rgb = new Uint8Array(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) rgb.set(paint(x, y) ?? [0, 0, 0], (y * WIDTH + x) * 3);
  }
  return rgb;
}

const WHITE: [number, number, number] = [255, 255, 255];
const cell = (codes: string, col: number, row: number) => codes[row * COLS + col];

describe("inkCodes", () => {
  it("inks dark shapes on white, with the level following how much of a cell is dark", () => {
    // Solid from column 4 across, and half of column 3.
    const shape = picture((x) => (x >= 3 * SAMPLES_X + SAMPLES_X / 2 ? [0, 0, 0] : WHITE));
    const codes = inkCodes(shape, COLS, ROWS);
    expect(cell(codes, 0, 0)).toBe(BLANK);
    expect(cell(codes, 3, 4)).toBe("d");
    expect(cell(codes, 8, 4)).toBe("e");
  });
});

describe("isStencil", () => {
  it("takes flat dark shapes on white", () => {
    expect(isStencil(picture((x) => (x < 12 ? [0, 0, 0] : WHITE)))).toBe(true);
  });

  it("turns down a light drawing on black, and a photograph", () => {
    expect(isStencil(picture((x) => (x < 4 ? WHITE : null)))).toBe(false);
    expect(isStencil(picture((x, y) => [80 + ((x * 7) % 120), 90 + ((y * 5) % 100), 110]))).toBe(
      false,
    );
  });
});

describe("encodeRuns", () => {
  it("round-trips a tone map", () => {
    const codes = "aaaacdeecdaaaaaaaaaaaa";
    expect(encodeRuns(codes)).toBe("a4cde2cda12");
    expect(decodeRuns(encodeRuns(codes))).toBe(codes);
  });
});

describe("placeCodes", () => {
  it("lays a narrow picture into the columns it is given", () => {
    const cols = 4;
    const placed = placeCodes(blankCodes(), "e".repeat(cols * GRID_ROWS), GRID_COLS - cols, cols);
    expect(placed).toHaveLength(GRID_COLS * GRID_ROWS);
    expect(placed.slice(0, GRID_COLS)).toBe(BLANK.repeat(GRID_COLS - cols) + "e".repeat(cols));
  });
});

describe("clearBoxes", () => {
  it("blanks the cells under a box and a margin around it, and no others", () => {
    const cellW = CANVAS_WIDTH / GRID_COLS;
    const cellH = CANVAS_HEIGHT / GRID_ROWS;
    const box = { left: 20 * cellW, top: 10 * cellH, right: 30 * cellW, bottom: 12 * cellH };
    const cleared = clearBoxes("e".repeat(GRID_COLS * GRID_ROWS), [box]);
    const at = (col: number, row: number) => cleared[row * GRID_COLS + col];
    expect(at(25, 11)).toBe(BLANK);
    expect(at(18, 9)).toBe(BLANK);
    expect(at(17, 11)).toBe("e");
    expect(at(25, 14)).toBe("e");
  });
});

describe("gridRowsHtml", () => {
  it("types the stream in reading order, with paper cells as spaces", () => {
    const codes = `aaee${BLANK.repeat(GRID_COLS - 4)}`;
    const [row] = gridRowsHtml(codes, "abcdef");
    expect(row).toBe(`  <span class="tb-e">cd</span>${" ".repeat(GRID_COLS - 4)}`);
  });

  it("escapes markup in the stream", () => {
    const [row] = gridRowsHtml("e".repeat(GRID_COLS), "<&>");
    expect(row.startsWith('<span class="tb-e">&lt;&amp;&gt;')).toBe(true);
  });
});

const rowsOf = (plan: { row: number }[]) => plan.map((row) => row.row).toSorted((a, b) => a - b);

describe("typingPlan", () => {
  // A picture in rows 10..19, columns 100..139.
  const picture10 = placeCodes(
    blankCodes(),
    (BLANK.repeat(40 * 10) + "e".repeat(40 * 10)).padEnd(40 * GRID_ROWS, BLANK),
    100,
    40,
  );
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const inked = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19];

  it.each(TYPING_STYLES)("%s types only the rows with ink, on time", (style) => {
    const { erase, type } = typingPlan(blankCodes(), picture10, style, random);
    expect(erase).toEqual([]);
    expect(rowsOf(type)).toEqual(inked);
    for (const row of type) {
      expect(row).toMatchObject({ from: 100, to: 140 });
      expect(row.delay).toBeGreaterThanOrEqual(0);
      expect(row.delay + row.duration).toBeLessThanOrEqual(TYPE.total + 1);
    }
  });

  it("types a bloom from the middle row outwards, each row from its middle", () => {
    const { type } = typingPlan(blankCodes(), picture10, "bloom", random);
    const delay = (row: number) => type.find((typing) => typing.row === row)?.delay ?? 0;
    expect(delay(14)).toBeLessThan(delay(10));
    expect(delay(15)).toBeLessThan(delay(19));
    expect(type.every((row) => row.origin === "centre")).toBe(true);
  });

  it("alternates direction row by row on a shuttle", () => {
    const { type } = typingPlan(blankCodes(), picture10, "shuttle", random);
    expect(new Set(type.map((row) => row.origin))).toEqual(new Set(["left", "right"]));
  });

  it("deletes the old picture's rows, and sooner than the new ones are typed", () => {
    const { erase, type } = typingPlan(picture10, blankCodes(), "typists", random);
    expect(type).toEqual([]);
    expect(rowsOf(erase)).toEqual(inked);
    for (const row of erase) expect(row.delay + row.duration).toBeLessThanOrEqual(ERASE.total + 1);
  });

  it("has nothing to do between two empty slides", () => {
    expect(typingPlan(blankCodes(), blankCodes(), "scatter", random)).toEqual({
      erase: [],
      type: [],
    });
  });
});

describe("twoInks", () => {
  it("keeps both inks inside the shape and picks out the lower-right edge", () => {
    const row = "cdeeee".padEnd(GRID_COLS, BLANK);
    const result = twoInks(row.repeat(4));
    expect(result.slice(0, 6)).toBe("cdehhh");
    expect(result.slice(3 * GRID_COLS, 3 * GRID_COLS + 6)).toBe("fghhhh");
    expect(result.replaceAll(/[^a]/g, "x")).toBe(row.repeat(4).replaceAll(/[^a]/g, "x"));
  });

  it("keeps the right edge even when the next line starts with ink", () => {
    expect(twoInks("e".repeat(4 * GRID_COLS)).slice(GRID_COLS - 4, GRID_COLS)).toBe("ehhh");
  });
});
