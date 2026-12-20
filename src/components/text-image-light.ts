// Lamps over a text image (TextImage.astro). The pointer leads one lamp and
// the others keep their places around the middle of the frame, each a
// different shade of the section's ink. The image's ink stands in their
// light, and two canvases over the lettering tint what the light reaches:
// one the ink, one the paper. On a touch screen the lead hangs at a fixed
// height in the window instead, so the light crosses the image as the page
// scrolls.
//
// The light is worked out once per shade and not once per lamp (see
// radiance.ts), so more lamps cost nothing.

import { type Field, fluence, makeField } from "../utils/typed-art/radiance";
import { lampTransmittance } from "./text-image";
import { readPaused } from "./wall-typist";

// Each lamp: its place as a turn about the middle of the frame from the
// lead, the milliseconds it takes to catch most of the way up, and where its
// colour falls between the first of the canvas's shades and the last.
const LAMPS = [
  { turn: 0, lag: 70, shade: 0.5 },
  { turn: 1 / 3, lag: 260, shade: 0 },
  { turn: 2 / 3, lag: 520, shade: 1 },
];
// How far from the middle the other lamps sit, as a share of the lead's.
const REACH = 0.85;
// Squares along the longer side of the lamps' grid.
const SIZE = 64;
// How bright a lamp is, and how much light it takes to tint a square.
const POWER = 0.45;
const GAIN = 16;
// The light fades out over this share of the frame at each edge, so a pool
// never ends on a straight line.
const EDGE = 0.1;
// The canvases' opacity under the pointer, and under the hanging lamps.
const POINTER = 0.85;
const HANGING = 0.55;
// How far down the window the lead hangs.
const HANG = 0.42;

interface Point {
  x: number;
  y: number;
}

/** From 0 at either end of a run of squares to 1 in from the edge. */
function fade(i: number, length: number) {
  const t = Math.min(1, (Math.min(i, length - 1 - i) + 0.5) / (EDGE * length));
  return t * t * (3 - 2 * t);
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A lamp's place for a lead at `point`, both as shares of the frame. */
function place(point: Point, turn: number): Point {
  if (turn === 0) return point;
  const angle = 2 * Math.PI * turn;
  const dx = (point.x - 0.5) * REACH;
  const dy = (point.y - 0.5) * REACH;
  return {
    x: clamp(0.5 + dx * Math.cos(angle) - dy * Math.sin(angle)),
    y: clamp(0.5 + dx * Math.sin(angle) + dy * Math.cos(angle)),
  };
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

/**
 * A canvas's shades (its --lamp-1 to --lamp-3) as 256 colours running from
 * the first to the last, four bytes each.
 */
function readShades(canvas: HTMLCanvasElement): Uint8ClampedArray | null {
  const strip = document.createElement("canvas");
  strip.width = 256;
  strip.height = 1;
  const context = strip.getContext("2d");
  if (!context) return null;
  const gradient = context.createLinearGradient(0, 0, 256, 0);
  try {
    for (const [i, stop] of [0, 0.5, 1].entries()) {
      // Through `color`, so the browser resolves the shade to a plain colour.
      canvas.style.color = `var(--lamp-${i + 1})`;
      gradient.addColorStop(stop, getComputedStyle(canvas).color);
    }
  } catch {
    // The canvas can't read the colour, so the image goes unlit.
    return null;
  } finally {
    canvas.style.color = "";
  }
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 1);
  return context.getImageData(0, 0, 256, 1).data;
}

interface Layer {
  context: CanvasRenderingContext2D;
  image: ImageData;
  shades: Uint8ClampedArray;
}

interface Rig {
  field: Field;
  across: number;
  down: number;
  // The lamps' glow and the light it gives, in the first shade and the last.
  emission: [Float32Array, Float32Array];
  light: [Float32Array, Float32Array];
  edge: Float32Array;
  layers: Layer[];
}

function makeRig(grid: HTMLElement, canvases: readonly HTMLCanvasElement[]): Rig | null {
  const { rows, cols } = readLevels(grid);
  const width = grid.offsetWidth;
  const height = grid.offsetHeight;
  if (!cols || !width || !height) return null;

  const scale = SIZE / Math.max(width, height);
  const across = Math.max(2, Math.round(width * scale));
  const down = Math.max(2, Math.round(height * scale));
  const layers = canvases.flatMap((canvas): Layer[] => {
    const context = canvas.getContext("2d");
    const shades = readShades(canvas);
    if (!context || !shades) return [];
    canvas.width = across;
    canvas.height = down;
    return [{ context, image: context.createImageData(across, down), shades }];
  });
  if (layers.length === 0) return null;

  const squares = () => new Float32Array(SIZE * SIZE);
  return {
    field: makeField(SIZE, lampTransmittance(rows, cols, SIZE, across, down)),
    across,
    down,
    emission: [squares(), squares()],
    light: [squares(), squares()],
    edge: Float32Array.from(
      { length: across * down },
      (_, i) => fade(i % across, across) * fade(Math.floor(i / across), down),
    ),
    layers,
  };
}

/** Lights the image from the lamps, each at its share of the way across. */
function draw(rig: Rig, lamps: readonly Point[]) {
  const { field, across, down, emission, light, edge, layers } = rig;
  const [first, last] = emission;
  first.fill(0);
  last.fill(0);
  for (const [i, { x, y }] of lamps.entries()) {
    // Shared between the four squares around the lamp, so it moves smoothly.
    const px = Math.min(across - 1, Math.max(0, x * across - 0.5));
    const py = Math.min(down - 1, Math.max(0, y * down - 0.5));
    const left = Math.min(across - 2, Math.floor(px));
    const top = Math.min(down - 2, Math.floor(py));
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const share = POWER * (1 - Math.abs(px - left - dx)) * (1 - Math.abs(py - top - dy));
      const square = (top + dy) * SIZE + left + dx;
      first[square] += share * (1 - LAMPS[i].shade);
      last[square] += share * LAMPS[i].shade;
    }
  }
  fluence(field, first, light[0]);
  fluence(field, last, light[1]);
  for (let row = 0; row < down; row++) {
    for (let col = 0; col < across; col++) {
      const i = (row * across + col) * 4;
      const a = light[0][row * SIZE + col];
      const b = light[1][row * SIZE + col];
      const shade = a + b > 0 ? Math.round((255 * b) / (a + b)) * 4 : 0;
      const alpha = 255 * edge[i / 4] * (1 - Math.exp(-GAIN * (a + b)));
      for (const { image, shades } of layers) {
        image.data[i] = shades[shade];
        image.data[i + 1] = shades[shade + 1];
        image.data[i + 2] = shades[shade + 2];
        image.data[i + 3] = alpha;
      }
    }
  }
  for (const { image, context } of layers) context.putImageData(image, 0, 0);
}

export function mountLight(grid: HTMLElement) {
  const frame = grid.parentElement!;
  const canvases = [...frame.querySelectorAll<HTMLCanvasElement>(".text-image-light")];
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(hover: none)");
  let rig: Rig | null | undefined;
  // Where the lamps are, and where the lead is heading, as shares of the frame.
  let lamps: Point[] | undefined;
  let lead: Point = { x: 0.5, y: 0.5 };
  let pointer = false;
  let onScreen = false;
  let request = 0;
  let last = 0;

  const still = () => motion.matches || readPaused();

  function step(now: number) {
    request = 0;
    rig ??= makeRig(grid, canvases);
    if (!rig) return;
    const goals = LAMPS.map(({ turn }) => place(lead, turn));
    const elapsed = now - last;
    last = now;
    let settled = true;
    lamps = goals.map((goal, i) => {
      const from = lamps?.[i] ?? goal;
      const pull = 1 - Math.exp(-elapsed / LAMPS[i].lag);
      const lamp = { x: from.x + (goal.x - from.x) * pull, y: from.y + (goal.y - from.y) * pull };
      if (Math.hypot(goal.x - lamp.x, goal.y - lamp.y) < 0.002) return goal;
      settled = false;
      return lamp;
    });
    draw(rig, lamps);
    if (!settled) request = requestAnimationFrame(step);
  }

  function shine(to: Point, opacity: number) {
    lead = to;
    for (const canvas of canvases) canvas.style.opacity = String(opacity);
    if (!request) {
      last = performance.now();
      request = requestAnimationFrame(step);
    }
  }

  function dim() {
    for (const canvas of canvases) canvas.style.opacity = "0";
    // The next light starts where it lands instead of sliding there.
    lamps = undefined;
  }

  // The lead hangs HANG of the way down the window, and drifts across the
  // image as the image passes under it.
  function hang() {
    if (pointer) return;
    if (!onScreen || !touch.matches || still()) return dim();
    const bounds = grid.getBoundingClientRect();
    const passed = (innerHeight * HANG - bounds.top) / bounds.height;
    const past = Math.max(-passed, passed - 1, 0);
    if (past >= 0.5) return dim();
    const y = clamp(passed);
    shine({ x: 0.2 + 0.6 * y, y }, HANGING * (1 - 2 * past));
  }

  // A finger leaves the lamps hanging: the magnifier is already under it.
  function point(event: PointerEvent) {
    if (still() || event.pointerType === "touch") return;
    const bounds = grid.getBoundingClientRect();
    pointer = true;
    shine(
      {
        x: (event.clientX - bounds.left) / bounds.width,
        y: (event.clientY - bounds.top) / bounds.height,
      },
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
