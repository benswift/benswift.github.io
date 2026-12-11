// Types a deck's backgrounds. One grid of text sits behind every slide, and
// each slide change types the next slide's picture over the last in reading
// order. Reveal's print view has every slide on its own page, so there each
// slide gets a grid of its own, already typed.

import {
  blankCodes,
  type Box,
  CANVAS_WIDTH,
  clearBoxes,
  decodeRuns,
  GRID_COLS,
  GRID_ROWS,
  gridRowsHtml,
} from "./tone-map";

const TYPE_MS = 650;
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

function gridElement(slide: Element): HTMLElement {
  const grid = document.createElement("div");
  grid.className = "text-bg-grid";
  grid.style.setProperty("--tb-cols", String(GRID_COLS));
  grid.style.setProperty("--tb-rows", String(GRID_ROWS));
  grid.innerHTML = gridRowsHtml(slideCodes(slide), slide.getAttribute("data-tb-words") ?? "·")
    .map((row) => `<span class="text-bg-row">${row}</span>`)
    .join("");
  return grid;
}

// Everything typed so far, in reading order: the finished rows at full width
// and the row being typed up to the caret.
function typedClip(typed: number): string {
  const row = Math.floor(typed / GRID_COLS);
  const x = ((typed % GRID_COLS) / GRID_COLS) * 100;
  const y0 = (row / GRID_ROWS) * 100;
  const y1 = ((row + 1) / GRID_ROWS) * 100;
  return `polygon(0 0, 100% 0, 100% ${y0}%, ${x}% ${y0}%, ${x}% ${y1}%, 0 ${y1}%)`;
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
          const grid = gridElement(slide);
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
  let frame: number | undefined;
  let shown = "";

  function show(slide: Element) {
    const key = slide.getAttribute("data-tb") ?? "";
    // A run of slides with no picture has nothing to retype.
    if (key === "" && shown === "") return;
    shown = key;
    if (frame !== undefined) cancelAnimationFrame(frame);
    // Any picture still being typed is dropped; the one before it stays
    // underneath until the new one covers it.
    while (layer.children.length > 1) layer.lastElementChild?.remove();

    const grid = gridElement(slide);
    const settle = () => {
      grid.style.clipPath = "";
      grid.dataset.settled = "";
      while (layer.firstElementChild && layer.firstElementChild !== grid) {
        layer.firstElementChild.remove();
      }
    };
    layer.append(grid);
    if (still) {
      settle();
      return;
    }

    const total = GRID_COLS * GRID_ROWS;
    let typed = 0;
    let last = performance.now();
    grid.style.clipPath = typedClip(0);
    const step = (now: number) => {
      // Uneven bursts read as typing; the cap stops a hidden tab catching up
      // all at once.
      const dt = Math.min(now - last, 50);
      last = now;
      typed = Math.min(total, typed + (dt / TYPE_MS) * total * (0.4 + Math.random() * 1.2));
      if (typed < total) {
        grid.style.clipPath = typedClip(typed);
        frame = requestAnimationFrame(step);
      } else {
        settle();
      }
    };
    frame = requestAnimationFrame(step);
  }

  document.addEventListener("astromotion:slidechange", () => {
    const slide = slides.querySelector("section.present");
    if (slide) show(slide);
  });
}
