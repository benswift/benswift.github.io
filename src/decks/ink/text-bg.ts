// Types a deck's backgrounds. One grid of text sits behind every slide, and
// each slide change deletes the old picture and types the next slide's, row
// by row, in one of several ways (TYPING_STYLES in typing-plan.ts). Reveal's
// print view has every slide on its own page, so there each slide gets a grid
// of its own, already typed.
//
// Three lamps (lamps.ts) wash every slide's paper in shades of the deck's
// ink, each drifting round a slow Lissajous figure of its own. A picture
// leaves its shadow in the wash, and so do the words of an `impact` slide.

import { LAMP_COUNT, makeLamps, type Point } from "../../utils/typed-art/lamps";
import { rowAnimation } from "../../utils/typed-art/row-animation";
import { pickStyle, type RowTyping, type TypingStyle } from "../../utils/typed-art/typing-plan";
import {
  blankCodes,
  type Box,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  clearBoxes,
  decodeRuns,
  GRID_COLS,
  GRID_ROWS,
  gridRowsHtml,
  twoInks,
  typingPlan,
} from "./tone-map";

const CELL_WIDTH = CANVAS_WIDTH / GRID_COLS;
const ROW_HEIGHT = CANVAS_HEIGHT / GRID_ROWS;
// Text the grid clears a space for on a slide whose picture runs behind it.
const TEXT_BLOCKS = "h1, h2, h3, h4, p, li, blockquote, pre, table";

// How much of a lamp's light each cell code stops, as a share of full ink.
const INK_SHARE: Record<string, number> = { c: 0.45, d: 0.75, e: 1, f: 0.45, g: 0.75, h: 1 };
// The wash's opacity.
const LAMP_LIT = 0.7;
// How much of the lamps' light a word on an `impact` slide stops, against a
// cell of full ink, and the shares of its line box trimmed from the top and
// bottom to leave the body of the letters.
const WORD_INK = 2.4;
const WORD_TRIM = { top: 0.26, bottom: 0.2 };
// Each lamp's path: the seconds it takes to swing across the slide and back,
// and up and down and back. No two share a factor, so the three never fall
// into step.
const LAMP_PERIODS = [
  [61, 43],
  [79, 53],
  [97, 67],
];
// How far a lamp swings from the middle of the slide, as shares of its width
// and height.
const LAMP_SWING = { x: 0.36, y: 0.3 };
// Milliseconds between redraws: the lamps move too slowly to need every frame.
const LAMP_REDRAW = 100;

/** Where the lamps are `seconds` into their paths. */
function lampPlaces(seconds: number): Point[] {
  return Array.from({ length: LAMP_COUNT }, (_, i) => {
    const [across, down] = LAMP_PERIODS[i % LAMP_PERIODS.length];
    return {
      x: 0.5 + LAMP_SWING.x * Math.sin((2 * Math.PI * seconds) / across + 2.1 * i),
      y: 0.5 + LAMP_SWING.y * Math.sin((2 * Math.PI * seconds) / down + 1.3 * i),
    };
  });
}

/** Where these stretches of a slide's text are drawn, in canvas pixels. */
function textBoxes(slide: Element, ranges: Iterable<Range>): Box[] {
  const frame = slide.getBoundingClientRect();
  const scale = frame.width / CANVAS_WIDTH;
  const boxes: Box[] = [];
  for (const range of ranges) {
    for (const rect of range.getClientRects()) {
      if (rect.width === 0 || rect.height === 0) continue;
      boxes.push({
        left: (rect.left - frame.left) / scale,
        top: (rect.top - frame.top) / scale,
        right: (rect.right - frame.left) / scale,
        bottom: (rect.bottom - frame.top) / scale,
      });
    }
  }
  return boxes;
}

function slideCodes(slide: Element): string {
  const runs = slide.getAttribute("data-tb");
  if (!runs) return blankCodes();
  const codes = decodeRuns(runs);
  if (!slide.hasAttribute("data-tb-full")) return codes;

  // Each line of text as its own box.
  const blocks = [...slide.querySelectorAll(TEXT_BLOCKS)]
    .filter((block) => !block.closest("aside.notes"))
    .map((block) => {
      const range = document.createRange();
      range.selectNodeContents(block);
      return range;
    });
  return clearBoxes(codes, textBoxes(slide, blocks));
}

/**
 * The body of every word showing on an `impact` slide, for the lamps to cast
 * its shadow. Other slides have too much text for that to be anything but
 * stripes.
 */
function wordBoxes(slide: Element): Box[] {
  if (!slide.classList.contains("impact")) return [];
  const words: Range[] = [];
  const texts = document.createTreeWalker(slide, NodeFilter.SHOW_TEXT);
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    if (text.parentElement?.closest("aside.notes")) continue;
    for (const word of (text.nodeValue ?? "").matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      words.push(range);
    }
  }
  return textBoxes(slide, words).map((box) => {
    const height = box.bottom - box.top;
    return {
      ...box,
      top: box.top + WORD_TRIM.top * height,
      bottom: box.bottom - WORD_TRIM.bottom * height,
    };
  });
}

function gridElement(codes: string, words: string): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "text-bg-grid";
  grid.style.setProperty("--tb-cols", String(GRID_COLS));
  grid.style.setProperty("--tb-rows", String(GRID_ROWS));
  grid.innerHTML = gridRowsHtml(twoInks(codes), words)
    .map((row) => `<span class="text-bg-row">${row}</span>`)
    .join("");
  return grid;
}

const caretAt = (col: number) => ({
  transform: `translateX(${col * CELL_WIDTH}px)`,
  opacity: 1,
});

const nothing = () => {};

const slideWords = (slide: Element) => slide.getAttribute("data-tb-words") ?? "·";

/**
 * Type one row of `grid` behind a caret, a few characters at a time, out from
 * where the plan says it starts; or delete it, by running that backwards.
 */
function typeRow(grid: Element, typing: RowTyping, erase: boolean): Animation[] {
  const row = grid.children[typing.row];
  if (!(row instanceof HTMLElement)) return [];
  const { from, to } = typing;
  const steps = Math.max(4, Math.round((to - from) / 3));
  const { start, clips, timing } = rowAnimation(typing, GRID_COLS, steps);

  // One caret for each end the typing runs towards.
  const carets = [from, to]
    .filter((end) => end !== start)
    .map((end) => {
      const caret = document.createElement("span");
      caret.className = "text-bg-caret";
      caret.style.top = `${typing.row * ROW_HEIGHT}px`;
      grid.append(caret);
      const path = [caretAt(start), caretAt(end)];
      return caret.animate(erase ? path.toReversed() : path, timing);
    });

  return [row.animate(erase ? clips.toReversed() : clips, { ...timing, fill: "both" }), ...carets];
}

export function mountTextBg() {
  if (!document.querySelector('meta[name="deck-theme"][content="ink"]')) return;
  const slides = document.querySelector(".reveal .slides");
  if (!slides) return;

  const params = new URLSearchParams(location.search);
  if (params.has("print-pdf")) {
    // Reveal announces its print pages once they are laid out, which is when
    // each slide's text can be measured.
    document.addEventListener(
      "pdf-ready",
      () => {
        for (const slide of slides.querySelectorAll("section[data-tb]")) {
          const layer = document.createElement("div");
          layer.className = "text-bg";
          layer.setAttribute("aria-hidden", "true");
          const grid = gridElement(slideCodes(slide), slideWords(slide));
          layer.append(grid);
          slide.prepend(layer);
        }
      },
      { once: true },
    );
    return;
  }

  const layer = document.createElement("div");
  layer.className = "text-bg";
  layer.setAttribute("aria-hidden", "true");
  slides.prepend(layer);

  const wash = document.createElement("canvas");
  wash.className = "text-bg-light";
  wash.setAttribute("aria-hidden", "true");
  layer.after(wash);

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let shown = blankCodes();
  let words: Box[] = [];
  const lamps = makeLamps([wash], () => ({
    ink(x, y) {
      const left = x * CANVAS_WIDTH;
      const top = y * CANVAS_HEIGHT;
      const inWord = words.some(
        (box) => left >= box.left && left < box.right && top >= box.top && top < box.bottom,
      );
      if (inWord) return WORD_INK;
      return (
        INK_SHARE[shown[Math.floor(y * GRID_ROWS) * GRID_COLS + Math.floor(x * GRID_COLS)]] ?? 0
      );
    },
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
  }));
  // A deck inside another page (the speaker view's previews) goes unlit.
  const framed = window.self !== window.top;
  let lit = false;
  let drawn = 0;

  function drift(now: number) {
    if (!lit) return;
    if (now - drawn >= LAMP_REDRAW) {
      drawn = now;
      lamps.hold(lampPlaces(now / 1000), LAMP_LIT);
    }
    requestAnimationFrame(drift);
  }

  function light(on: boolean) {
    if (on === lit) return;
    lit = on;
    if (on) requestAnimationFrame(drift);
    else lamps.dim();
  }

  let previous: TypingStyle | null = null;
  // `?typing=bloom` keeps to one way of typing, for looking at it.
  const forced = params.get("typing");
  let typing: Animation[] = [];
  let settle = nothing;
  motion.addEventListener("change", () => {
    settle();
    if (motion.matches) light(false);
  });

  function show(slide: Element) {
    // A picture still being typed is finished at once, and retyped from there.
    settle();
    const codes = slideCodes(slide);
    const style = pickStyle(previous, forced, Math.random);
    const plan = typingPlan(shown, codes, style, Math.random);
    if (plan.type.length) previous = style;
    shown = codes;
    words = wordBoxes(slide);
    lamps.reset();
    // A discussion break paints its own paper, which would cover the wash.
    wash.classList.toggle("text-bg-light-over", slide.matches(".impact.talk"));
    light(!framed && !motion.matches && !params.has("astromotion-export"));
    // A run of slides with no picture has nothing to retype.
    if (plan.erase.length === 0 && plan.type.length === 0) return;

    const old = layer.lastElementChild;
    const grid = gridElement(codes, slideWords(slide));
    layer.append(grid);
    const finish = () => {
      settle = nothing;
      for (const animation of typing) animation.cancel();
      typing = [];
      for (const caret of grid.querySelectorAll(".text-bg-caret")) caret.remove();
      while (layer.firstElementChild && layer.firstElementChild !== grid) {
        layer.firstElementChild.remove();
      }
    };
    settle = finish;
    if (motion.matches || params.has("astromotion-export")) {
      finish();
      return;
    }

    typing = [
      ...(old ? plan.erase.flatMap((row) => typeRow(old, row, true)) : []),
      ...plan.type.flatMap((row) => typeRow(grid, row, false)),
    ];
    // A rejection is a cancelled animation: a later slide change has already
    // settled this picture.
    void Promise.all(typing.map((animation) => animation.finished)).then(finish, nothing);
  }

  let current: Element | null = null;
  const follow = () => {
    const slide = slides.querySelector("section.present");
    if (!slide || slide === current) return;
    current = slide;
    show(slide);
  };
  document.addEventListener("astromotion:slidechange", follow);
  // The export view and the speaker view's previews dispatch no slide events,
  // so the slide's own class is watched too, and read once it is laid out.
  new MutationObserver(() => requestAnimationFrame(follow)).observe(slides, {
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
}
