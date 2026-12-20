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
// Pure functions over typed arrays; a Field holds the buffers for one grid.

interface Level {
  // Columns a ray of this level spans, and how many rays fit along the grid.
  length: number;
  count: number;
  forward: Float32Array;
  backward: Float32Array;
  forwardGrad: Float32Array;
  backwardGrad: Float32Array;
  // Per orientation: fixed by the grid's opacity, so worked out once.
  through: [Float32Array, Float32Array];
  cone: Float32Array;
}

export interface Field {
  size: number;
  levels: Level[];
  // Half a cell's transmittance, per orientation and then for a level and a
  // diagonal crossing, with a dark opaque row of padding so a ray that leaves
  // one side doesn't come back in the other.
  half: [Float32Array[], Float32Array[]];
  glow: Float32Array;
  grad: Float32Array;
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
 * Visits the joins that build one level from the one below: a ray of rise D
 * is a first half of rise a and a second of rise D - a, a being D / 2 rounded
 * down and then up. The two are averaged when they differ.
 */
function eachJoin(
  level: Level,
  stride: number,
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
      for (let j = 0; j < count; j++) {
        visit(
          ((rise + length) * count + j) * stride,
          ((a + below) * count * 2 + 2 * j) * stride,
          ((rise - a + below) * count * 2 + 2 * j + 1) * stride,
          a,
          weight,
          weight * level.cone[rise + length],
        );
      }
    }
  }
}

/**
 * A field for a square grid, `size` cells a side (a power of two).
 * `transmittance` is the share of light each cell lets through, row by row.
 */
export function makeField(size: number, transmittance: ArrayLike<number>): Field {
  if (size < 2 || (size & (size - 1)) !== 0) throw new Error("A field's size is a power of two");
  const stride = size + 1;
  const halves = () => new Float32Array(size * stride);
  const half: Field["half"] = [
    [halves(), halves()],
    [halves(), halves()],
  ];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const t = Math.sqrt(Math.min(1, Math.max(0, transmittance[y * size + x])));
      half[0][0][x * stride + y] = half[1][0][y * stride + x] = t;
      half[0][1][x * stride + y] = half[1][1][y * stride + x] = t ** Math.SQRT2;
    }
  }

  const levels: Level[] = [];
  for (let length = 1; length <= size; length *= 2) {
    const count = size / length;
    const cells = (2 * length + 1) * count * stride;
    levels.push({
      length,
      count,
      forward: new Float32Array(cells),
      backward: new Float32Array(cells),
      forwardGrad: new Float32Array(cells),
      backwardGrad: new Float32Array(cells),
      through: [new Float32Array(cells), new Float32Array(cells)],
      cone: Float32Array.from({ length: 2 * length + 1 }, (_, i) => cone(length, i - length)),
    });
  }

  for (const o of [0, 1] as const) {
    const base = levels[0].through[o];
    for (let rise = -1; rise <= 1; rise++) {
      const t = half[o][Math.abs(rise)];
      for (let u = 0; u < size; u++) {
        for (let v = 0; v < stride; v++) {
          const w = (v + rise + stride) % stride;
          base[((rise + 1) * size + u) * stride + v] = t[u * stride + v] * t[u * stride + w];
        }
      }
    }
    for (let k = 1; k < levels.length; k++) {
      const out = levels[k].through[o];
      const prev = levels[k - 1].through[o];
      eachJoin(levels[k], stride, (ray, first, second, shift, weight) => {
        for (let v = 0; v < stride; v++) {
          const w = (v + shift + stride) % stride;
          out[ray + v] += weight * prev[first + v] * prev[second + w];
        }
      });
    }
  }

  return {
    size,
    levels,
    half,
    glow: new Float32Array(size * stride),
    grad: new Float32Array(size * stride),
  };
}

function solve(field: Field, o: 0 | 1) {
  const { size, levels, glow, grad } = field;
  const stride = size + 1;
  const base = levels[0];

  // Up: a cell's two halves make the shortest rays, and each level joins the
  // rays of the one below.
  for (let rise = -1; rise <= 1; rise++) {
    const t = field.half[o][Math.abs(rise)];
    const bright = rise === 0 ? 1 : GLOW_DIAGONAL;
    for (let u = 0; u < size; u++) {
      const cell = u * stride;
      const ray = ((rise + 1) * size + u) * stride;
      for (let v = 0; v < stride; v++) {
        const w = (v + rise + stride) % stride;
        base.forward[ray + v] = bright * (glow[cell + w] + t[cell + w] * glow[cell + v]);
        base.backward[ray + v] = bright * (glow[cell + v] + t[cell + v] * glow[cell + w]);
      }
    }
  }
  for (let k = 1; k < levels.length; k++) {
    const { forward, backward } = levels[k];
    const prev = levels[k - 1];
    const through = prev.through[o];
    forward.fill(0);
    backward.fill(0);
    eachJoin(levels[k], stride, (ray, first, second, shift, weight) => {
      for (let v = 0; v < stride; v++) {
        let w = v + shift;
        if (w < 0) w += stride;
        else if (w >= stride) w -= stride;
        forward[ray + v] +=
          weight * (prev.forward[second + w] + through[second + w] * prev.forward[first + v]);
        backward[ray + v] +=
          weight * (prev.backward[first + v] + through[first + v] * prev.backward[second + w]);
      }
    });
  }

  // Down: each ray hands its halves the light arriving at its ends, plus the
  // light the halves send each other.
  levels.at(-1)!.forwardGrad.fill(0);
  levels.at(-1)!.backwardGrad.fill(0);
  for (let k = levels.length - 1; k >= 1; k--) {
    const { forwardGrad, backwardGrad } = levels[k];
    const prev = levels[k - 1];
    const through = prev.through[o];
    prev.forwardGrad.fill(0);
    prev.backwardGrad.fill(0);
    eachJoin(levels[k], stride, (ray, first, second, shift, weight, angle) => {
      for (let v = 0; v < stride; v++) {
        let w = v + shift;
        if (w < 0) w += stride;
        else if (w >= stride) w -= stride;
        const gf = weight * forwardGrad[ray + v];
        const gb = weight * backwardGrad[ray + v];
        prev.forwardGrad[first + v] += through[second + w] * gf + angle * prev.backward[second + w];
        prev.forwardGrad[second + w] += gf;
        prev.backwardGrad[first + v] += gb;
        prev.backwardGrad[second + w] += through[first + v] * gb + angle * prev.forward[first + v];
      }
    });
  }
  for (let rise = -1; rise <= 1; rise++) {
    const t = field.half[o][Math.abs(rise)];
    const bright = rise === 0 ? 1 : GLOW_DIAGONAL;
    const angle = base.cone[rise + 1] * bright;
    for (let u = 0; u < size; u++) {
      const cell = u * stride;
      const ray = ((rise + 1) * size + u) * stride;
      for (let v = 0; v < stride; v++) {
        const w = (v + rise + stride) % stride;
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
 * `out` run row by row, `size` cells to a row.
 */
export function fluence(
  field: Field,
  emission: ArrayLike<number>,
  out: Float32Array = new Float32Array(field.size ** 2),
): Float32Array {
  const { size, glow, grad } = field;
  const stride = size + 1;
  out.fill(0);
  for (const o of [0, 1] as const) {
    glow.fill(0);
    grad.fill(0);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        glow[o === 0 ? x * stride + y : y * stride + x] = emission[y * size + x];
      }
    }
    solve(field, o);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        out[y * size + x] += grad[o === 0 ? x * stride + y : y * stride + x] / 2;
      }
    }
  }
  return out;
}
