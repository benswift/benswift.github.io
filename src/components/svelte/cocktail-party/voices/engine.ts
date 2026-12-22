// Runs one mesm-tts voice in WebAssembly: phoneme ids in, 24 kHz audio out,
// with how long each phoneme took. A typed rewrite of upstream's pdn.mjs (see
// mesm-tts/README.md), without its streaming and benchmark modes.

export const SAMPLE_RATE = 24000;
/** Phoneme durations come in frames of this many samples. */
export const FRAME = 300;

const DTYPES = { f32: 0, f16: 1, q8: 2, q4: 3, i32: 4, q6: 5 };

interface PdnTensor {
  name: string;
  dtype: keyof typeof DTYPES;
  off: number;
  shape?: number[];
  rows?: number;
  cols?: number;
  bits?: number;
  group?: number;
  ngroups?: number;
  soff?: number;
}

interface PdnHeader {
  cfg: { icfg: number[]; fcfg: number[]; text: { max_pos: number } };
  tensors: PdnTensor[];
}

interface PdnExports {
  memory: WebAssembly.Memory;
  pdn_alloc: (bytes: number) => number;
  pdn_init: (blob: number, tensors: number, count: number, ints: number, floats: number) => number;
  pdn_set_alpha: (alpha: number) => void;
  pdn_noise_mode: (fixed: number, seed: number) => void;
  pdn_text: (ids: number, count: number, speed: number) => number;
  pdn_decode: () => number;
  pdn_wave: () => number;
  pdn_durs: () => number;
}

export interface Utterance {
  samples: Float32Array<ArrayBuffer>;
  // One per phoneme id, in frames.
  durations: Int32Array;
}

export interface Voice {
  /**
   * `speed` is a multiple of the voice's natural rate. `liveliness` stretches
   * its intonation: 1 is as trained, and more is more excitable.
   */
  speak: (ids: Int32Array, speed: number, liveliness: number) => Utterance;
}

/** Whether the browser runs the faster build of the engine. */
export function relaxedSimd(): boolean {
  // A module whose one function uses f32x4.relaxed_madd.
  return WebAssembly.validate(
    new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 125, 1, 125, 3, 2, 1, 0, 4, 5, 1, 112, 1, 1, 1,
      5, 3, 1, 0, 1, 7, 14, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1, 102, 0, 0, 10, 22, 1, 20,
      1, 1, 123, 32, 0, 253, 19, 34, 1, 32, 1, 32, 1, 253, 133, 2, 253, 31, 0, 11,
    ]),
  );
}

function parse(file: Uint8Array): { header: PdnHeader; blob: Uint8Array } {
  if (new TextDecoder().decode(file.subarray(0, 4)) !== "PDN1") {
    throw new Error("This isn't a voice file");
  }
  const length = new DataView(file.buffer, file.byteOffset).getUint32(4, true);
  return {
    header: JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + length))),
    blob: file.subarray(8 + length),
  };
}

/** The table the engine finds its tensors by: 64 bytes each, name first. */
function describe(tensors: readonly PdnTensor[]): Uint8Array {
  const table = new Uint8Array(64 * tensors.length);
  const view = new DataView(table.buffer);
  for (const [i, tensor] of tensors.entries()) {
    const { rows, cols, shape } = tensor;
    const count = shape ? shape.reduce((a, b) => a * b, 1) : (rows ?? 0) * (cols ?? 0);
    table.set(new TextEncoder().encode(tensor.name).subarray(0, 23), 64 * i);
    const fields = [
      DTYPES[tensor.dtype],
      rows || 1,
      rows ? (cols ?? 0) : count,
      tensor.off,
      tensor.bits ?? 0,
      tensor.group ?? 0,
      tensor.ngroups ?? 0,
      tensor.soff ?? 0,
      count,
    ];
    for (const [k, field] of fields.entries()) view.setInt32(64 * i + 24 + 4 * k, field, true);
  }
  return table;
}

const asBytes = (values: Int32Array | Float32Array) =>
  new Uint8Array(values.buffer, values.byteOffset, values.byteLength);

export async function loadVoice(module: WebAssembly.Module, file: Uint8Array): Promise<Voice> {
  const instance = await WebAssembly.instantiate(module, {});
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the engine's own exports
  const engine = instance.exports as unknown as PdnExports;
  const { header, blob } = parse(file);
  const put = (bytes: Uint8Array) => {
    const at = engine.pdn_alloc(bytes.byteLength);
    new Uint8Array(engine.memory.buffer).set(bytes, at);
    return at;
  };

  const weights = put(blob);
  const table = put(describe(header.tensors));
  // Zeros for flags that older voice files leave out.
  const ints = put(asBytes(Int32Array.from([...header.cfg.icfg, 0, 0, 0, 0, 0, 0, 0, 0])));
  const floats = put(asBytes(Float32Array.from(header.cfg.fcfg)));
  const longest = header.cfg.text.max_pos;
  const input = engine.pdn_alloc(4 * longest);
  const missing = engine.pdn_init(weights, table, header.tensors.length, ints, floats);
  if (missing > 0) throw new Error(`The voice file is missing ${missing} of its tensors`);

  let seed = 1;
  const speak: Voice["speak"] = (ids, speed, liveliness) => {
    const count = Math.min(ids.length, longest);
    new Int32Array(engine.memory.buffer, input, count).set(ids.subarray(0, count));
    engine.pdn_set_alpha(liveliness);
    engine.pdn_noise_mode(0, seed++);
    engine.pdn_text(input, count, speed);
    const durations = new Int32Array(engine.memory.buffer, engine.pdn_durs(), count).slice();
    const length = engine.pdn_decode();
    return {
      durations,
      samples: new Float32Array(engine.memory.buffer, engine.pdn_wave(), length).slice(),
    };
  };
  // A first short utterance gets the browser to optimise the hot loops.
  speak(Int32Array.from([0, 50, 60, 0]), 1, 1);
  return { speak };
}
