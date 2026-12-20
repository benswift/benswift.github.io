// Lamps over a grid of typed text, each a different shade of the page's ink.
// The grid's ink stands in their light (radiance.ts), and canvases laid over
// the lettering tint what the light reaches. Either one lamp leads and the
// others keep their places around the middle of the frame, following more
// slowly, or the caller puts each lamp where it wants it.
//
// The light is worked out once per end of the range of shades and not once
// per lamp, so more lamps cost nothing.

import { type Field, fluence, makeField } from "./radiance";

// Each lamp: its place as a turn about the middle of the frame from the
// lead, the milliseconds it takes to catch most of the way up, and where its
// colour falls between the first of a canvas's shades and the last.
const LAMPS = [
  { turn: 0, lag: 70, shade: 0.5 },
  { turn: 1 / 3, lag: 260, shade: 0 },
  { turn: 2 / 3, lag: 520, shade: 1 },
];
// How far from the middle the other lamps sit, as a share of the lead's.
const REACH = 0.85;
// Squares along the longer side of the lamps' grid.
const SIZE = 64;
// The share of a lamp's light that full ink stops in one square, and bare
// paper.
const INK = 0.25;
const PAPER = 0.006;
// How bright a lamp is, and how much light it takes to tint a square.
const POWER = 0.45;
const GAIN = 16;
// The light fades out over this share of the frame at each edge, so a pool
// never ends on a straight line.
const EDGE = 0.1;

/** A place in the frame, as shares of its width and height. */
export interface Point {
  x: number;
  y: number;
}

/** What the lamps light: how much ink (0 to 1) lies at each place. */
export interface Scene {
  ink: (x: number, y: number) => number;
  // The frame's proportions, in any unit.
  width: number;
  height: number;
}

export interface Lamps {
  /** Light the lamps, the lead heading for `lead` and the others following. */
  shine: (lead: Point, opacity: number) => void;
  /** Light the lamps at these places, one each, at once. */
  hold: (places: readonly Point[], opacity: number) => void;
  dim: () => void;
  /** Read the scene again before the next light: its ink has changed. */
  reset: () => void;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** From 0 at either end of a run of squares to 1 in from the edge. */
function fade(i: number, length: number) {
  const t = Math.min(1, (Math.min(i, length - 1 - i) + 0.5) / (EDGE * length));
  return t * t * (3 - 2 * t);
}

/** A lamp's place for a lead at `point`. */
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

/**
 * How much light each square of the lamps' grid lets through. The grid is
 * `size` squares a side and the scene takes its top left `across` by `down`.
 * A square takes the mean of the ink under its four quarters; squares off
 * the scene are open air.
 */
export function transmittance(
  ink: Scene["ink"],
  size: number,
  across: number,
  down: number,
): Float32Array {
  const through = (x: number, y: number) => (1 - PAPER) * (1 - INK * ink(x / across, y / down));
  const squares = new Float32Array(size * size).fill(1);
  for (let y = 0; y < down; y++) {
    for (let x = 0; x < across; x++) {
      squares[y * size + x] =
        (through(x + 0.25, y + 0.25) +
          through(x + 0.75, y + 0.25) +
          through(x + 0.25, y + 0.75) +
          through(x + 0.75, y + 0.75)) /
        4;
    }
  }
  return squares;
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
    // The canvas can't read the colour, so the scene goes unlit.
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

function makeRig(scene: Scene, canvases: readonly HTMLCanvasElement[]): Rig | null {
  const scale = SIZE / Math.max(scene.width, scene.height);
  const across = Math.max(2, Math.round(scene.width * scale));
  const down = Math.max(2, Math.round(scene.height * scale));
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
    field: makeField(SIZE, transmittance(scene.ink, SIZE, across, down)),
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

/** How many lamps there are, for a caller that places each one. */
export const LAMP_COUNT = LAMPS.length;

/**
 * Lamps drawn on `canvases`, which lie over the scene and each carry three
 * shades (--lamp-1 to --lamp-3). `scene` is read when the lamps are first
 * lit, and returns null while there's nothing to light.
 */
export function makeLamps(
  canvases: readonly HTMLCanvasElement[],
  scene: () => Scene | null,
): Lamps {
  let rig: Rig | null = null;
  // Where the lamps are, and where the lead is heading.
  let lamps: Point[] | null = null;
  let lead: Point = { x: 0.5, y: 0.5 };
  let request = 0;
  let last = 0;

  function ready(): Rig | null {
    if (!rig) {
      const found = scene();
      rig = found && makeRig(found, canvases);
    }
    return rig;
  }

  function glow(opacity: number) {
    for (const canvas of canvases) canvas.style.opacity = String(opacity);
  }

  function step(now: number) {
    request = 0;
    const lit = ready();
    if (!lit) return;
    const elapsed = now - last;
    last = now;
    let settled = true;
    lamps = LAMPS.map(({ turn, lag }, i) => {
      const goal = place(lead, turn);
      const from = lamps?.[i] ?? goal;
      const pull = 1 - Math.exp(-elapsed / lag);
      const lamp = { x: from.x + (goal.x - from.x) * pull, y: from.y + (goal.y - from.y) * pull };
      if (Math.hypot(goal.x - lamp.x, goal.y - lamp.y) < 0.002) return goal;
      settled = false;
      return lamp;
    });
    draw(lit, lamps);
    if (!settled) request = requestAnimationFrame(step);
  }

  function light() {
    if (request) return;
    last = performance.now();
    request = requestAnimationFrame(step);
  }

  return {
    shine(to, opacity) {
      lead = to;
      glow(opacity);
      light();
    },
    hold(places, opacity) {
      const lit = ready();
      if (!lit) return;
      lamps = [...places];
      glow(opacity);
      draw(lit, lamps);
    },
    dim() {
      glow(0);
      // The next light starts where it lands instead of sliding there.
      lamps = null;
    },
    reset() {
      rig = null;
    },
  };
}
