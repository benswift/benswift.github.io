// Types a deck's backgrounds. One grid of text sits behind every slide, and
// each slide change deletes the old picture and types the next slide's, row
// by row (typingPlan in tone-map.ts has the schedule). Reveal's print view has every
// slide on its own page, so there each slide gets a grid of its own, already
// typed.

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
  type RowTyping,
  typingPlan,
} from "./tone-map";

const CELL_WIDTH = CANVAS_WIDTH / GRID_COLS;
const ROW_HEIGHT = CANVAS_HEIGHT / GRID_ROWS;
// Text the grid clears a space for on a slide whose picture runs behind it.
const TEXT_BLOCKS = "h1, h2, h3, h4, p, li, blockquote, pre, table";

function slideCodes(slide: Element): string {
  const runs = slide.getAttribute("data-tb");
  if (!runs) return blankCodes();
  const codes = decodeRuns(runs);
  if (!slide.hasAttribute("data-tb-full")) return codes;

  // Each line of text as its own box, in canvas pixels.
  const frame = slide.getBoundingClientRect();
  const scale = frame.width / CANVAS_WIDTH;
  const boxes: Box[] = [];
  for (const block of slide.querySelectorAll(TEXT_BLOCKS)) {
    if (block.closest("aside.notes")) continue;
    const range = document.createRange();
    range.selectNodeContents(block);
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
  return clearBoxes(codes, boxes);
}

function gridElement(codes: string, words: string): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "text-bg-grid";
  grid.style.setProperty("--tb-cols", String(GRID_COLS));
  grid.style.setProperty("--tb-rows", String(GRID_ROWS));
  grid.innerHTML = gridRowsHtml(codes, words)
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
 * Type one row of `grid` behind a caret, a few characters at a time: left to
 * right to uncover it, or right to left to delete it.
 */
function typeRow(grid: Element, typing: RowTyping, erase: boolean): Animation[] {
  const row = grid.children[typing.row];
  if (!(row instanceof HTMLElement)) return [];
  const left = (typing.from / GRID_COLS) * 100;
  const right = 100 - (typing.to / GRID_COLS) * 100;
  const timing: KeyframeAnimationOptions = {
    delay: typing.delay,
    duration: typing.duration,
    easing: `steps(${Math.max(4, Math.round((typing.to - typing.from) / 3))})`,
  };
  const none = `inset(0 ${100 - left}% 0 ${left}%)`;
  const all = `inset(0 ${right}% 0 ${left}%)`;

  const caret = document.createElement("span");
  caret.className = "text-bg-caret";
  caret.style.top = `${typing.row * ROW_HEIGHT}px`;
  grid.append(caret);
  const ends = [caretAt(typing.from), caretAt(typing.to)];

  return [
    row.animate([{ clipPath: erase ? all : none }, { clipPath: erase ? none : all }], {
      ...timing,
      fill: "both",
    }),
    caret.animate(erase ? ends.toReversed() : ends, timing),
  ];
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
          grid.dataset.settled = "";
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

  // An export captures each slide as it lands, so nothing is left typing.
  const still =
    params.has("astromotion-export") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  let shown = blankCodes();
  let typing: Animation[] = [];
  let settle = nothing;

  function show(slide: Element) {
    // A picture still being typed is finished at once, and retyped from there.
    settle();
    const codes = slideCodes(slide);
    const plan = typingPlan(shown, codes, Math.random);
    shown = codes;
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
      grid.dataset.settled = "";
      while (layer.firstElementChild && layer.firstElementChild !== grid) {
        layer.firstElementChild.remove();
      }
    };
    settle = finish;
    if (still) {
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

  document.addEventListener("astromotion:slidechange", () => {
    const slide = slides.querySelector("section.present");
    if (slide) show(slide);
  });
}
