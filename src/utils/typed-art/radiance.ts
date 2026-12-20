// Light in a 2D grid of cells that each let some of it through: where a set
// of glowing cells sends its light, and what stands in the way.
//
// The method is Orion Reed's Reciprocal Holographic Radiance Cascades
// (https://bsky.app/profile/orionreed.com/post/3n52urh6ptk2x). A ray is the
// light leaving its far end (F), the light leaving its near end (B) and the
// share of light it lets through (T). The pass up joins rays end to end, each
// level twice as long as the last and with twice the slopes, and scores every
// join by the light its two halves send each other. That score, the energy,
// is a sum over every pair of cells in sight of one another, so its gradient
// with respect to a cell's glow is the light arriving at that cell. The pass
// down is that gradient, taken level by level in reverse. The cost depends on
// the size of the grid and not on how many cells glow.
//
// The rays of one sweep run within 45° of one side of the grid, so there are
// two sweeps: one marching along the grid's width and one along its height.
//
// Pure functions over typed arrays; a Field holds the buffers for one grid.

interface Level {
  // Cells along the march that a ray of this level spans.
  length: number;
  // The rays of one slope come in blocks, one for each place along the march
  // a ray can start, a block holding one ray for every cell across it.
  // `every` lists the blocks and `inside` those that touch the grid, the
  // march being padded with open air to a power of two.
  count: number;
  every: number[];
  inside: number[];
  forward: Float32Array;
  backward: Float32Array;
  forwardGrad: Float32Array;
  backwardGrad: Float32Array;
  // Fixed by the grid's opacity, so worked out once.
  through: Float32Array;
  cone: Float32Array;
}

interface Sweep {
  // Cells along the march, and across it with one dark opaque cell of
  // padding, so a ray that leaves one side doesn't come back in the other.
  steps: number;
  stride: number;
  levels: Level[];
  // Half a cell's transmittance, for a level crossing and a diagonal one.
  half: [Float32Array, Float32Array];
  glow: Float32Array;
  grad: Float32Array;
}

export interface Field {
  across: number;
  down: number;
  // Marching along the width, then along the height.
  sweeps: [Sweep, Sweep];
}

// A ray crossing a cell on the diagonal passes through more of it: √2 times
// the ink, and a glow brighter by GLOW_DIAGONAL at each end of the ray, which
// together keep a lamp's light even in every direction.
const GLOW_DIAGONAL = 2 ** 0.25;

/** The angle taken up by the rays of one slope, within 45° of the axis. */
function cone(length: number, rise: number): number {
  return (
    Math.atan(Math.min(1, (rise + 0.5) / length)) - Math.atan(Math.max(-1, (rise - 0.5) / length))
  );
}

/**
 * Visits the joins that build `blocks` of one level from the level below: a
 * ray of rise D is a first half of rise a and a second of rise D - a, a being
 * D / 2 rounded down and then up. The two are averaged when they differ.
 * `shift` is how many cells across the second half starts from the first.
 */
function eachJoin(
  level: Level,
  stride: number,
  blocks: readonly number[],
  visit: (
    ray: number,
    first: number,
    second: number,
    shift: number,
    weight: number,
    angle: number,
  ) => void,
) {
  const { length, count } = level;
  const below = length / 2;
  for (let rise = -length; rise <= length; rise++) {
    const down = Math.floor(rise / 2);
    const up = rise - down;
    const weight = down === up ? 1 : 0.5;
    for (let a = down; a <= up; a++) {
      const shift = ((a % stride) + stride) % stride;
      for (const j of blocks) {
        visit(
          ((rise + length) * count + j) * stride,
          ((a + below) * count * 2 + 2 * j) * stride,
          ((rise - a + below) * count * 2 + 2 * j + 1) * stride,
          shift,
          weight,
          weight * level.cone[rise + length],
        );
      }
    }
  }
}

/** A sweep `steps` cells long and `breadth` across; `through(u, v)` is a cell's transmittance. */
function makeSweep(
  steps: number,
  breadth: number,
  through: (u: number, v: number) => number,
): Sweep {
  const stride = breadth + 1;
  let span = 2;
  while (span < steps) span *= 2;

  const cells = () => new Float32Array(span * stride);
  const half: Sweep["half"] = [cells(), cells()];
  for (let u = 0; u < span; u++) {
    for (let v = 0; v < breadth; v++) {
      const t = u < steps ? Math.sqrt(Math.min(1, Math.max(0, through(u, v)))) : 1;
      half[0][u * stride + v] = t;
      half[1][u * stride + v] = t ** Math.SQRT2;
    }
  }

  const levels: Level[] = [];
  for (let length = 1; length <= span; length *= 2) {
    const count = span / length;
    const rays = () => new Float32Array((2 * length + 1) * count * stride);
    const every = Array.from({ length: count }, (_, j) => j);
    levels.push({
      length,
      count,
      every,
      inside: every.filter((j) => j * length < steps),
      forward: rays(),
      backward: rays(),
      forwardGrad: rays(),
      backwardGrad: rays(),
      through: rays(),
      cone: Float32Array.from({ length: 2 * length + 1 }, (_, i) => cone(length, i - length)),
    });
  }

  const base = levels[0].through;
  for (let rise = -1; rise <= 1; rise++) {
    const t = half[Math.abs(rise)];
    for (let u = 0; u < span; u++) {
      for (let v = 0; v < stride; v++) {
        const w = (v + rise + stride) % stride;
        base[((rise + 1) * span + u) * stride + v] = t[u * stride + v] * t[u * stride + w];
      }
    }
  }
  for (let k = 1; k < levels.length; k++) {
    const out = levels[k].through;
    const prev = levels[k - 1].through;
    eachJoin(levels[k], stride, levels[k].every, (ray, first, second, shift, weight) => {
      for (let v = 0; v < stride; v++) {
        const w = (v + shift) % stride;
        out[ray + v] += weight * prev[first + v] * prev[second + w];
      }
    });
  }

  return { steps, stride, levels, half, glow: cells(), grad: cells() };
}

/**
 * A field for a grid `across` cells by `down`. `transmittance` is the share
 * of light each cell lets through, row by row.
 */
export function makeField(across: number, down: number, transmittance: ArrayLike<number>): Field {
  return {
    across,
    down,
    sweeps: [
      makeSweep(across, down, (x, y) => transmittance[y * across + x]),
      makeSweep(down, across, (y, x) => transmittance[y * across + x]),
    ],
  };
}

/**
 * Fills `sweep.grad` with the light arriving at each cell from `sweep.glow`.
 * `lit` lists the places along the march where a cell glows.
 */
function solve(sweep: Sweep, lit: readonly number[]) {
  const { steps, stride, levels, half, glow, grad } = sweep;
  const base = levels[0];
  const span = base.count;

  // Up: a cell's two halves make the shortest rays, and each level joins the
  // rays of the one below. A ray nothing glows along stays dark, so only the
  // blocks with a glow under them are worked out. The longest rays are
  // joined to nothing, so their level is left out.
  base.forward.fill(0);
  base.backward.fill(0);
  for (let rise = -1; rise <= 1; rise++) {
    const t = half[Math.abs(rise)];
    const bright = rise === 0 ? 1 : GLOW_DIAGONAL;
    const shift = (rise + stride) % stride;
    for (const u of lit) {
      const cell = u * stride;
      const ray = ((rise + 1) * span + u) * stride;
      for (let v = 0; v < stride; v++) {
        const w = (v + shift) % stride;
        base.forward[ray + v] = bright * (glow[cell + w] + t[cell + w] * glow[cell + v]);
        base.backward[ray + v] = bright * (glow[cell + v] + t[cell + v] * glow[cell + w]);
      }
    }
  }
  let blocks = lit;
  for (let k = 1; k < levels.length - 1; k++) {
    const { forward, backward } = levels[k];
    const { forward: halfForward, backward: halfBackward, through } = levels[k - 1];
    blocks = [...new Set(blocks.map((j) => j >> 1))];
    forward.fill(0);
    backward.fill(0);
    eachJoin(levels[k], stride, blocks, (ray, first, second, shift, weight) => {
      for (let v = 0; v < stride; v++) {
        let w = v + shift;
        if (w >= stride) w -= stride;
        forward[ray + v] +=
          weight * (halfForward[second + w] + through[second + w] * halfForward[first + v]);
        backward[ray + v] +=
          weight * (halfBackward[first + v] + through[first + v] * halfBackward[second + w]);
      }
    });
  }

  // Down: each ray hands its halves the light arriving at its ends, plus the
  // light the halves send each other. Every cell of the grid is owed its
  // light, so this visits every block that touches the grid. No light
  // arrives at the ends of the longest rays: their gradients are never set.
  for (let k = levels.length - 1; k >= 1; k--) {
    const { forwardGrad, backwardGrad, inside } = levels[k];
    const {
      forward: halfForward,
      backward: halfBackward,
      forwardGrad: halfForwardGrad,
      backwardGrad: halfBackwardGrad,
      through,
    } = levels[k - 1];
    halfForwardGrad.fill(0);
    halfBackwardGrad.fill(0);
    eachJoin(levels[k], stride, inside, (ray, first, second, shift, weight, angle) => {
      for (let v = 0; v < stride; v++) {
        let w = v + shift;
        if (w >= stride) w -= stride;
        const gf = weight * forwardGrad[ray + v];
        const gb = weight * backwardGrad[ray + v];
        halfForwardGrad[first + v] += through[second + w] * gf + angle * halfBackward[second + w];
        halfForwardGrad[second + w] += gf;
        halfBackwardGrad[first + v] += gb;
        halfBackwardGrad[second + w] += through[first + v] * gb + angle * halfForward[first + v];
      }
    });
  }
  grad.fill(0);
  for (let rise = -1; rise <= 1; rise++) {
    const t = half[Math.abs(rise)];
    const bright = rise === 0 ? 1 : GLOW_DIAGONAL;
    const angle = base.cone[rise + 1] * bright;
    const shift = (rise + stride) % stride;
    for (let u = 0; u < steps; u++) {
      const cell = u * stride;
      const ray = ((rise + 1) * span + u) * stride;
      for (let v = 0; v < stride; v++) {
        const w = (v + shift) % stride;
        const gf = base.forwardGrad[ray + v];
        const gb = base.backwardGrad[ray + v];
        grad[cell + v] += bright * (t[cell + w] * gf + gb + angle * glow[cell + w]);
        grad[cell + w] += bright * (gf + t[cell + v] * gb + angle * glow[cell + v]);
      }
    }
  }
}

/**
 * The light arriving at every cell from the cells that glow. `emission` and
 * `out` run row by row, `across` cells to a row.
 */
export function fluence(
  field: Field,
  emission: ArrayLike<number>,
  out: Float32Array = new Float32Array(field.across * field.down),
): Float32Array {
  const { across, down } = field;
  out.fill(0);
  for (const [i, sweep] of field.sweeps.entries()) {
    const { stride, glow, grad } = sweep;
    // A cell's place in the sweep: along the march, then across it.
    const cell = (x: number, y: number) => (i === 0 ? x * stride + y : y * stride + x);
    const lit = new Set<number>();
    glow.fill(0);
    for (let y = 0; y < down; y++) {
      for (let x = 0; x < across; x++) {
        const value = emission[y * across + x];
        if (value === 0) continue;
        glow[cell(x, y)] = value;
        lit.add(i === 0 ? x : y);
      }
    }
    solve(sweep, [...lit]);
    for (let y = 0; y < down; y++) {
      for (let x = 0; x < across; x++) out[y * across + x] += grad[cell(x, y)] / 2;
    }
  }
  return out;
}
