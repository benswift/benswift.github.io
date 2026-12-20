// A lamp over a text image (TextImage.astro). The pointer is the lamp, the
// ink stands in its light, and a canvas over the lettering tints what the
// light reaches. On a touch screen the lamp hangs at a fixed height in the
// window instead, so its light crosses the image as the page scrolls.

import { type Field, fluence, makeField } from "../utils/typed-art/radiance";
import { lampTransmittance } from "./text-image";
import { readPaused } from "./wall-typist";

// How much light it takes to tint a cell.
const GAIN = 16;
// The light fades out over this share of the frame at each edge, so the pool
// never ends on a straight line.
const EDGE = 0.1;
// The canvas's opacity under the pointer, and under the hanging lamp.
const POINTER = 0.85;
const HANGING = 0.55;
// How far down the window the lamp hangs.
const HANG = 0.42;
// Milliseconds for the lamp to catch most of the way up with the pointer.
const LAG = 70;

/** From 0 at either end of a run of squares to 1 in from the edge. */
function fade(i: number, length: number) {
  const t = Math.min(1, (Math.min(i, length - 1 - i) + 0.5) / (EDGE * length));
  return t * t * (3 - 2 * t);
}

/** Ink levels cell by cell, read back from the grid's runs. */
function readLevels(grid: HTMLElement) {
  const segmenter = new Intl.Segmenter();
  const rows = Array.from(grid.querySelectorAll(".text-image-row"), (row) =>
    [...row.children].flatMap((run) => {
      const level = Number(/ti-(\d)/.exec(run.className)?.[1] ?? 0);
      const length = [...segmenter.segment(run.textContent ?? "")].length;
      return Array.from<number>({ length }).fill(level);
    }),
  );
  return { rows, cols: Math.max(0, ...rows.map((row) => row.length)) };
}

interface Lamp {
  field: Field;
  across: number;
  down: number;
  emission: Float32Array;
  light: Float32Array;
  edge: Float32Array;
  // One canvas tints the ink and another the paper, each in its own colour.
  layers: { image: ImageData; context: CanvasRenderingContext2D }[];
}

function makeLamp(grid: HTMLElement, canvases: readonly HTMLCanvasElement[]): Lamp | null {
  const { rows, cols } = readLevels(grid);
  const width = grid.offsetWidth;
  const height = grid.offsetHeight;
  if (!cols || !width || !height) return null;

  // A narrow image has few enough pixels that a coarser grid looks the same.
  const size = width < 480 ? 64 : 128;
  const scale = size / Math.max(width, height);
  const across = Math.max(1, Math.round(width * scale));
  const down = Math.max(1, Math.round(height * scale));
  const layers = canvases.flatMap((canvas) => {
    const context = canvas.getContext("2d");
    if (!context) return [];
    canvas.width = across;
    canvas.height = down;
    // Any CSS colour, as the bytes a canvas holds.
    context.fillStyle = getComputedStyle(canvas).color;
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    context.clearRect(0, 0, 1, 1);
    const image = context.createImageData(across, down);
    for (let i = 0; i < image.data.length; i += 4) image.data.set([red, green, blue], i);
    return [{ image, context }];
  });

  const edge = Float32Array.from(
    { length: across * down },
    (_, i) => fade(i % across, across) * fade(Math.floor(i / across), down),
  );

  return {
    field: makeField(size, lampTransmittance(rows, cols, size, across, down)),
    across,
    down,
    emission: new Float32Array(size * size),
    light: new Float32Array(size * size),
    edge,
    layers,
  };
}

/** Lights the image from a lamp at (x, y), each a share of the way across. */
function draw(lamp: Lamp, x: number, y: number) {
  const { field, across, down, emission, light, edge, layers } = lamp;
  const { size } = field;
  // Shared between the four squares around the lamp, so it moves smoothly.
  const px = Math.min(across - 1, Math.max(0, x * across - 0.5));
  const py = Math.min(down - 1, Math.max(0, y * down - 0.5));
  const left = Math.min(across - 2, Math.floor(px));
  const top = Math.min(down - 2, Math.floor(py));
  emission.fill(0);
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ]) {
    const share = (1 - Math.abs(px - left - dx)) * (1 - Math.abs(py - top - dy));
    if (left + dx >= 0 && top + dy >= 0) emission[(top + dy) * size + left + dx] = share;
  }
  fluence(field, emission, light);
  for (let row = 0; row < down; row++) {
    for (let col = 0; col < across; col++) {
      const i = row * across + col;
      const alpha = 255 * edge[i] * (1 - Math.exp(-GAIN * light[row * size + col]));
      for (const { image } of layers) image.data[i * 4 + 3] = alpha;
    }
  }
  for (const { image, context } of layers) context.putImageData(image, 0, 0);
}

export function mountLight(grid: HTMLElement) {
  const frame = grid.parentElement!;
  const canvases = [...frame.querySelectorAll<HTMLCanvasElement>(".text-image-light")];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(hover: none)");
  let lamp: Lamp | null | undefined;
  // Where the lamp is and where it's heading, as shares of the frame.
  let at: { x: number; y: number } | undefined;
  let target = { x: 0.5, y: 0.5 };
  let pointer = false;
  let onScreen = false;
  let request = 0;
  let last = 0;

  const still = () => motion.matches || readPaused();

  function step(now: number) {
    request = 0;
    lamp ??= makeLamp(grid, canvases);
    if (!lamp) return;
    const pull = at ? 1 - Math.exp(-(now - last) / LAG) : 1;
    last = now;
    at ??= { ...target };
    at.x += (target.x - at.x) * pull;
    at.y += (target.y - at.y) * pull;
    const settled = Math.hypot(target.x - at.x, target.y - at.y) < 0.002;
    if (settled) at = { ...target };
    draw(lamp, at.x, at.y);
    if (!settled) request = requestAnimationFrame(step);
  }

  function shine(x: number, y: number, opacity: number) {
    target = { x, y };
    for (const canvas of canvases) canvas.style.opacity = String(opacity);
    if (!request) {
      last = performance.now();
      request = requestAnimationFrame(step);
    }
  }

  function dim() {
    for (const canvas of canvases) canvas.style.opacity = "0";
    // The next light starts where it lands instead of sliding there.
    at = undefined;
  }

  // The lamp hangs HANG of the way down the window, and drifts across the
  // image as the image passes under it.
  function hang() {
    if (pointer) return;
    if (!onScreen || !touch.matches || still()) return dim();
    const bounds = grid.getBoundingClientRect();
    const passed = (innerHeight * HANG - bounds.top) / bounds.height;
    const past = Math.max(-passed, passed - 1, 0);
    if (past >= 0.5) return dim();
    const y = Math.min(1, Math.max(0, passed));
    shine(0.2 + 0.6 * y, y, HANGING * (1 - 2 * past));
  }

  // A finger leaves the lamp hanging: the magnifier is already under it.
  function point(event: PointerEvent) {
    if (still() || event.pointerType === "touch") return;
    const bounds = grid.getBoundingClientRect();
    pointer = true;
    shine(
      (event.clientX - bounds.left) / bounds.width,
      (event.clientY - bounds.top) / bounds.height,
      POINTER,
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
  touch.addEventListener("change", hang);
  motion.addEventListener("change", release);
  // After the wall's own listener has recorded the choice.
  document
    .querySelector(".wall-toggle")
    ?.addEventListener("click", () => requestAnimationFrame(release));
}
