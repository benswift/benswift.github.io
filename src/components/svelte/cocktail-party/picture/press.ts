// Prints a sheet of text on a canvas with WebGL: one texture holds every
// letter at every weight, another the sheet, and a third the inks.

import { type Sheet, TONES } from "./sheet";

// Latin-1, in rows of 32 letters for each weight.
const FIRST = 32;
const ACROSS = 32;
const DOWN = 7;
// Type gets heavier as it gets darker, as in the site's text images.
export const WEIGHTS = [300, 400, 500, 600, 700, 800] as const;
// Where the letters sit in their cell.
export const BASELINE = 0.77;

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp usampler2D;
uniform usampler2D sheet;
uniform sampler2D letters;
uniform sampler2D palette;
uniform ivec2 cell;
uniform float height;
out vec4 colour;

void main() {
  ivec2 pixel = ivec2(gl_FragCoord.x, height - gl_FragCoord.y);
  uvec4 set = texelFetch(sheet, pixel / cell, 0);
  int tone = int(set.g);
  int weight = tone * ${WEIGHTS.length} / ${TONES};
  int letter = int(set.r) - ${FIRST};
  ivec2 at = pixel % cell + cell * ivec2(letter % ${ACROSS}, weight * ${DOWN} + letter / ${ACROSS});
  float cover = texelFetch(letters, at, 0).a;
  vec3 ink = texelFetch(palette, ivec2(tone, int(set.b)), 0).rgb;
  vec3 paper = texelFetch(palette, ivec2(${TONES}, 0), 0).rgb;
  colour = vec4(set.a == 1u ? mix(ink, paper, cover) : mix(paper, ink, cover), 1.0);
}`;

export interface PressOptions {
  fontFamily: string;
  // CSS colours: a tone ramp for each ink, lightest first, and the paper.
  inks: readonly (readonly string[])[];
  paper: string;
}

export interface Press {
  /** Sizes the sheet to the canvas. Cells are whole device pixels. */
  resize: (cols: number, rows: number, cellWidth: number, cellHeight: number) => void;
  print: (sheet: Sheet) => void;
  destroy: () => void;
}

function drawLetters({ fontFamily }: PressOptions, width: number, height: number): ImageData {
  const canvas = new OffscreenCanvas(width * ACROSS, height * DOWN * WEIGHTS.length);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.textAlign = "center";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#000";
  for (const [i, weight] of WEIGHTS.entries()) {
    // Recursive's letters are 0.6 em wide.
    context.font = `${weight} ${width / 0.6}px ${fontFamily}`;
    for (let letter = 0; letter < ACROSS * DOWN; letter++) {
      const char = String.fromCharCode(FIRST + letter);
      if (char.trim() === "") continue;
      const x = (letter % ACROSS) * width;
      const y = (i * DOWN + Math.floor(letter / ACROSS)) * height;
      context.save();
      context.beginPath();
      context.rect(x, y, width, height);
      context.clip();
      context.fillText(char, x + width / 2, y + height * BASELINE);
      context.restore();
    }
  }
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** The inks as pixels: a row each, with the paper after the last tone. */
function drawPalette({ inks, paper }: PressOptions): ImageData {
  const canvas = new OffscreenCanvas(TONES + 1, inks.length);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  for (const [y, tones] of inks.entries()) {
    for (const [x, tone] of [...tones, paper].entries()) {
      context.fillStyle = tone;
      context.fillRect(x, y, 1, 1);
    }
  }
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

const keepContext = (event: Event) => event.preventDefault();

/** Null if the browser has no WebGL 2. */
export function makePress(canvas: HTMLCanvasElement, options: PressOptions): Press | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;

  let size: { cols: number; rows: number; cellWidth: number; cellHeight: number } | undefined;
  let cells = new Uint8Array(0);
  let height: WebGLUniformLocation | null = null;
  let cell: WebGLUniformLocation | null = null;

  const texture = (unit: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) {
      gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
  };

  function setUp() {
    const program = gl!.createProgram();
    for (const [type, source] of [
      [gl!.VERTEX_SHADER, VERTEX],
      [gl!.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl!.createShader(type)!;
      gl!.shaderSource(shader, source);
      gl!.compileShader(shader);
      gl!.attachShader(program, shader);
    }
    gl!.linkProgram(program);
    if (!gl!.getProgramParameter(program, gl!.LINK_STATUS) && !gl!.isContextLost()) {
      throw new Error(gl!.getProgramInfoLog(program) ?? "The picture's shaders didn't compile");
    }
    gl!.useProgram(program);
    gl!.bindVertexArray(gl!.createVertexArray());
    for (const [unit, name] of ["sheet", "letters", "palette"].entries()) {
      texture(unit);
      gl!.uniform1i(gl!.getUniformLocation(program, name), unit);
    }
    height = gl!.getUniformLocation(program, "height");
    cell = gl!.getUniformLocation(program, "cell");
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl!.activeTexture(gl!.TEXTURE2);
    const palette = drawPalette(options);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, palette);
    const [red, green, blue] = palette.data.subarray(4 * TONES);
    gl!.clearColor(red / 255, green / 255, blue / 255, 1);
  }

  function fit() {
    if (!size) return;
    const { cols, rows, cellWidth, cellHeight } = size;
    canvas.width = cols * cellWidth;
    canvas.height = rows * cellHeight;
    cells = new Uint8Array(cols * rows * 4);
    gl!.viewport(0, 0, canvas.width, canvas.height);
    // Until something's printed on it, it's blank paper and not black.
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    gl!.uniform1f(height, canvas.height);
    gl!.uniform2i(cell, cellWidth, cellHeight);
    gl!.activeTexture(gl!.TEXTURE1);
    gl!.texImage2D(
      gl!.TEXTURE_2D,
      0,
      gl!.RGBA,
      gl!.RGBA,
      gl!.UNSIGNED_BYTE,
      drawLetters(options, cellWidth, cellHeight),
    );
  }

  const restore = () => {
    setUp();
    fit();
  };
  canvas.addEventListener("webglcontextlost", keepContext);
  canvas.addEventListener("webglcontextrestored", restore);
  setUp();

  return {
    resize(cols, rows, cellWidth, cellHeight) {
      size = { cols, rows, cellWidth, cellHeight };
      fit();
    },
    print({ cols, rows, chars, tones, inks, reversed }) {
      if (!size || size.cols !== cols || size.rows !== rows || gl.isContextLost()) return;
      for (let i = 0; i < cols * rows; i++) {
        cells[4 * i] = chars[i];
        cells[4 * i + 1] = tones[i];
        cells[4 * i + 2] = inks[i];
        cells[4 * i + 3] = reversed[i];
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8UI,
        cols,
        rows,
        0,
        gl.RGBA_INTEGER,
        gl.UNSIGNED_BYTE,
        cells,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() {
      canvas.removeEventListener("webglcontextlost", keepContext);
      canvas.removeEventListener("webglcontextrestored", restore);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
