// Lamps over a text image (TextImage.astro, and lamps.ts for the light). One
// canvas tints the ink and another the paper. The lead lamp hangs at a fixed
// height in the window, so the light crosses the image as the page scrolls.
// A mouse over the image leads instead.

import { makeLamps, type Scene } from "../utils/typed-art/lamps";
import { TEXT_IMAGE_LEVELS } from "./text-image";
import { readPaused } from "./wall-typist";

// The canvases' opacity when the lamps are lit.
const LIT = 0.8;
// How far down the window the lead hangs.
const HANG = 0.42;

/** The grid's ink, read back from its runs. */
function readScene(grid: HTMLElement): Scene | null {
  const segmenter = new Intl.Segmenter();
  const rows = Array.from(grid.querySelectorAll(".text-image-row"), (row) =>
    [...row.children].flatMap((run) => {
      const level = Number(/ti-(\d)/.exec(run.className)?.[1] ?? 0);
      const length = [...segmenter.segment(run.textContent ?? "")].length;
      return Array.from<number>({ length }).fill(level / (TEXT_IMAGE_LEVELS - 1));
    }),
  );
  const cols = Math.max(0, ...rows.map((row) => row.length));
  const width = grid.offsetWidth;
  const height = grid.offsetHeight;
  if (!cols || !width || !height) return null;
  return {
    ink: (x, y) => rows[Math.floor(y * rows.length)][Math.floor(x * cols)] ?? 0,
    width,
    height,
  };
}

export function mountLight(grid: HTMLElement) {
  const frame = grid.parentElement!;
  const canvases = [...frame.querySelectorAll<HTMLCanvasElement>(".text-image-light")];
  const lamps = makeLamps(canvases, () => readScene(grid));
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  let pointer = false;
  let onScreen = false;

  const still = () => motion.matches || readPaused();

  // The lead hangs HANG of the way down the window, and drifts across the
  // image as the image passes under it.
  function hang() {
    if (pointer) return;
    if (!onScreen || still()) {
      lamps.dim();
      return;
    }
    const bounds = grid.getBoundingClientRect();
    const passed = (innerHeight * HANG - bounds.top) / bounds.height;
    const past = Math.max(-passed, passed - 1, 0);
    if (past >= 0.5) {
      lamps.dim();
      return;
    }
    const y = Math.min(1, Math.max(0, passed));
    lamps.shine({ x: 0.2 + 0.6 * y, y }, LIT * (1 - 2 * past));
  }

  // A finger leaves the lamps hanging: the magnifier is already under it.
  function point(event: PointerEvent) {
    if (still() || event.pointerType === "touch") return;
    const bounds = grid.getBoundingClientRect();
    pointer = true;
    lamps.shine(
      {
        x: (event.clientX - bounds.left) / bounds.width,
        y: (event.clientY - bounds.top) / bounds.height,
      },
      LIT,
    );
  }

  function release() {
    pointer = false;
    hang();
  }

  frame.addEventListener("pointerdown", point);
  frame.addEventListener("pointermove", point);
  frame.addEventListener("pointerleave", release);
  frame.addEventListener("pointercancel", release);

  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) addEventListener("scroll", hang, { passive: true });
    else removeEventListener("scroll", hang);
    hang();
  }).observe(frame);
  addEventListener("resize", hang);
  motion.addEventListener("change", release);
  // After the wall's own listener has recorded the choice.
  document
    .querySelector(".wall-toggle")
    ?.addEventListener("click", () => requestAnimationFrame(release));
}
