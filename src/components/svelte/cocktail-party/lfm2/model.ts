// LFM2.5-350M on WebGPU, running many conversations at once (see kernels.ts).
//
// Each conversation is a row with its own short stretch of cache after a prompt
// prefix that every row shares, so seating a new conversation costs only the
// few tokens that make it different.

import {
  attend,
  CANDIDATES,
  convolve,
  embed,
  FEED_FORWARD,
  HEAD_DIM,
  HEADS,
  HIDDEN,
  KV_HEADS,
  matmul,
  MAX_SLOTS,
  norm,
  rotate,
  shortlist,
  swiglu,
  TILE_SLOTS,
  VOCAB,
} from "./kernels";

interface Tensor {
  dtype: "q8" | "q4" | "f16";
  offset: number;
  bytes: number;
  scales_offset?: number;
  scales_bytes?: number;
}

export interface Manifest {
  total_bytes: number;
  config: { layer_types: readonly ("conv" | "full_attention")[] };
  tensors: Record<string, Tensor>;
}

/** A token at a position in a row. */
export interface Slot {
  token: number;
  row: number;
  pos: number;
  // Whether to read back what might come next.
  want?: boolean;
}

/** The likeliest next tokens, in no particular order, with their logits. */
export interface Shortlist {
  ids: Uint32Array;
  logits: Float32Array;
}

export interface ModelShape {
  rows: number;
  prefix: number;
  own: number;
}

/** A run of the weight file, and the buffer it belongs in. */
interface Segment {
  offset: number;
  bytes: number;
  // Half-precision values the device needs as f32.
  widen: boolean;
  buffer: GPUBuffer;
  at: number;
}

interface Op {
  pipeline: GPUComputePipeline;
  group: GPUBindGroup;
  // Workgroups for a pass of so many slots, so many of them picked.
  size: (slots: number, picks: number) => [number, number];
}

const perSlot: Op["size"] = (slots) => [slots, 1];

const KV_WIDTH = KV_HEADS * HEAD_DIM;
const QKV_WIDTH = (HEADS + 2 * KV_HEADS) * HEAD_DIM;
// How much of the weight file to hold before handing it to the GPU.
const STAGING_BYTES = 4 * 1024 * 1024;

export async function requestDevice(): Promise<GPUDevice | null> {
  // Chrome can answer null while its GPU process is still starting.
  for (let attempt = 0; attempt < 3; attempt++) {
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    if (adapter) {
      return adapter.requestDevice({
        requiredFeatures: adapter.features.has("shader-f16") ? ["shader-f16"] : [],
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

/** Copies a stream of the weight file into the segments, which are in file order. */
export async function fill(
  stream: ReadableStream<Uint8Array>,
  segments: readonly Segment[],
  write: (segment: Segment, bytes: Uint8Array<ArrayBuffer>, at: number) => void,
  onBytes: (count: number) => void = () => {},
): Promise<void> {
  const staging = new Uint8Array(STAGING_BYTES);
  let held = 0;
  let index = 0;
  let position = 0;
  let written = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    let from = 0;
    while (from < value.length && index < segments.length) {
      const segment = segments[index];
      if (position < segment.offset) {
        // Padding between tensors.
        const skip = Math.min(segment.offset - position, value.length - from);
        from += skip;
        position += skip;
        continue;
      }
      const left = segment.bytes - written - held;
      const take = Math.min(left, staging.length - held, value.length - from);
      staging.set(value.subarray(from, from + take), held);
      held += take;
      from += take;
      position += take;
      if (held === staging.length || take === left) {
        write(segment, staging.subarray(0, held), written);
        written += held;
        held = 0;
        if (written === segment.bytes) {
          index++;
          written = 0;
        }
      }
    }
    onBytes(value.length);
  }
  if (index < segments.length) throw new Error("The language model's download was cut short");
}

function widenHalf(bytes: Uint8Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  return Float32Array.from(new Float16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2));
}

export class Lfm2 {
  readonly shape: ModelShape;
  readonly #device: GPUDevice;
  readonly #ops: Op[];
  readonly #slots: GPUBuffer;
  readonly #count: GPUBuffer;
  readonly #best: GPUBuffer;
  readonly #readback: GPUBuffer;
  readonly #states: { live: GPUBuffer; saved: GPUBuffer }[];

  static async load(
    device: GPUDevice,
    manifest: Manifest,
    weights: ReadableStream<Uint8Array>,
    shape: ModelShape,
    onBytes?: (count: number) => void,
  ): Promise<Lfm2> {
    const half = device.features.has("shader-f16");
    const segments: Segment[] = [];
    const make = (size: number, usage: number = GPUBufferUsage.STORAGE) =>
      device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });

    // A buffer for some runs of the weight file, end to end.
    const place = (runs: readonly { offset: number; bytes: number }[], widen: boolean) => {
      const grow = widen ? 2 : 1;
      const buffer = make(runs.reduce((sum, run) => sum + run.bytes, 0) * grow);
      let at = 0;
      for (const run of runs) {
        segments.push({ ...run, widen, buffer, at });
        at += run.bytes * grow;
      }
      return buffer;
    };
    const tensors = (...names: string[]) => {
      const infos = names.map((name) => manifest.tensors[name]);
      const scales = infos.flatMap(({ scales_offset: offset, scales_bytes: bytes }) =>
        offset === undefined || bytes === undefined ? [] : [{ offset, bytes }],
      );
      return {
        weights: place(infos, infos[0].dtype === "f16" && !half),
        scales: scales.length > 0 ? place(scales, !half) : undefined,
      };
    };

    const floats = (count: number) => make(count * 4);
    const slots = make(MAX_SLOTS * 16);
    const count = make(16);
    const h = floats(MAX_SLOTS * HIDDEN);
    const normed = floats(MAX_SLOTS * HIDDEN);
    const qkv = floats(MAX_SLOTS * QKV_WIDTH);
    const q = floats(MAX_SLOTS * HIDDEN);
    const gates = floats(MAX_SLOTS * 3 * HIDDEN);
    const mixed = floats(MAX_SLOTS * HIDDEN);
    const ffa = floats(MAX_SLOTS * FEED_FORWARD);
    const ffb = floats(MAX_SLOTS * FEED_FORWARD);
    const ff = floats(MAX_SLOTS * FEED_FORWARD);
    const logits = floats(shape.rows * VOCAB);
    const best = make(
      shape.rows * CANDIDATES * 8,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    );

    const options = { half, prefix: shape.prefix, own: shape.own };
    const pipelines = new Map<string, Promise<GPUComputePipeline>>();
    const ops: Promise<Op>[] = [];
    // Bindings by number: 0 to 5 are the kernel's own, 8 the counts, 9 the slots.
    const op = (code: string, buffers: Record<number, GPUBuffer>, size: Op["size"]) => {
      let pipeline = pipelines.get(code);
      if (!pipeline) {
        pipeline = device.createComputePipelineAsync({
          layout: "auto",
          compute: { module: device.createShaderModule({ code }) },
        });
        pipelines.set(code, pipeline);
      }
      ops.push(
        pipeline.then((ready) => ({
          pipeline: ready,
          size,
          group: device.createBindGroup({
            layout: ready.getBindGroupLayout(0),
            entries: Object.entries(buffers).map(([binding, buffer]) => ({
              binding: Number(binding),
              resource: { buffer },
            })),
          }),
        })),
      );
    };
    const linear = (
      names: string[],
      outs: number,
      ins: number,
      x: GPUBuffer,
      y: GPUBuffer,
      accumulate = false,
    ) => {
      const { weights: w, scales } = tensors(...names);
      op(
        matmul(options, { outs, ins, accumulate }),
        { 0: w, 1: scales!, 2: x, 3: y, 8: count },
        (t, picks) => [outs / 64, Math.ceil((outs === VOCAB ? picks : t) / TILE_SLOTS)],
      );
    };
    const normalise = (name: string) => {
      op(norm(options), { 0: h, 1: tensors(name).weights, 2: normed }, perSlot);
    };

    const embedding = tensors("model.embed_tokens.weight");
    op(embed(options), { 0: embedding.weights, 1: embedding.scales!, 2: h, 9: slots }, perSlot);

    const states: { live: GPUBuffer; saved: GPUBuffer }[] = [];
    for (const [i, type] of manifest.config.layer_types.entries()) {
      const name = (part: string) => `model.layers.${i}.${part}.weight`;
      normalise(name("operator_norm"));
      if (type === "conv") {
        linear([name("conv.in_proj")], 3 * HIDDEN, HIDDEN, normed, gates);
        // The last row holds the shared prefix while it's being read.
        const live = make(
          (shape.rows + 1) * HIDDEN * 8,
          GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
        );
        states.push({ live, saved: make(HIDDEN * 8, GPUBufferUsage.COPY_SRC) });
        op(
          convolve(options),
          {
            0: gates,
            1: tensors(name("conv.conv")).weights,
            2: mixed,
            3: live,
            8: count,
            9: slots,
          },
          () => [HIDDEN / 256, 1],
        );
        linear([name("conv.out_proj")], HIDDEN, HIDDEN, mixed, h, true);
      } else {
        linear(
          ["q_proj", "k_proj", "v_proj"].map((part) => name(`self_attn.${part}`)),
          QKV_WIDTH,
          HIDDEN,
          normed,
          qkv,
        );
        const bytes = (shape.prefix + shape.rows * shape.own) * KV_WIDTH * (half ? 2 : 4);
        const keys = make(bytes);
        const values = make(bytes);
        op(
          rotate(options),
          {
            0: qkv,
            1: tensors(name("self_attn.q_layernorm")).weights,
            2: tensors(name("self_attn.k_layernorm")).weights,
            3: q,
            4: keys,
            5: values,
            9: slots,
          },
          (t) => [t * (HEADS + KV_HEADS), 1],
        );
        op(attend(options), { 0: q, 1: keys, 2: values, 3: mixed, 9: slots }, (t) => [
          t * HEADS,
          1,
        ]);
        linear([name("self_attn.out_proj")], HIDDEN, HIDDEN, mixed, h, true);
      }
      normalise(name("ffn_norm"));
      linear([name("feed_forward.w1")], FEED_FORWARD, HIDDEN, normed, ffa);
      linear([name("feed_forward.w3")], FEED_FORWARD, HIDDEN, normed, ffb);
      op(swiglu(), { 0: ffa, 1: ffb, 2: ff }, (t) => [Math.ceil((t * FEED_FORWARD) / 256), 1]);
      linear([name("feed_forward.w2")], HIDDEN, FEED_FORWARD, ff, h, true);
    }
    op(
      norm(options, true),
      { 0: h, 1: tensors("model.embedding_norm.weight").weights, 2: normed, 9: slots },
      (_, picks) => [picks, 1],
    );
    linear(["lm_head.weight"], VOCAB, HIDDEN, normed, logits);
    op(shortlist(), { 0: logits, 1: best }, (_, picks) => [VOCAB / 64, picks]);

    // Pipelines compile while the weights arrive.
    const [ready] = await Promise.all([
      Promise.all(ops),
      fill(
        weights,
        segments.toSorted((a, b) => a.offset - b.offset),
        ({ buffer, widen, at }, bytes, offset) => {
          if (widen) device.queue.writeBuffer(buffer, at + 2 * offset, widenHalf(bytes));
          else device.queue.writeBuffer(buffer, at + offset, bytes);
        },
        onBytes,
      ),
    ]);
    return new Lfm2(device, shape, ready, { slots, count, best }, states);
  }

  private constructor(
    device: GPUDevice,
    shape: ModelShape,
    ops: Op[],
    buffers: { slots: GPUBuffer; count: GPUBuffer; best: GPUBuffer },
    states: { live: GPUBuffer; saved: GPUBuffer }[],
  ) {
    this.#device = device;
    this.shape = shape;
    this.#ops = ops;
    this.#slots = buffers.slots;
    this.#count = buffers.count;
    this.#best = buffers.best;
    this.#states = states;
    this.#readback = device.createBuffer({
      size: buffers.best.size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
  }

  /**
   * One pass over up to MAX_SLOTS slots, each row's contiguous and in order.
   * Returns a shortlist for each slot that wants one. One pass at a time.
   */
  async run(slots: readonly Slot[]): Promise<Shortlist[]> {
    const device = this.#device;
    const data = new Uint32Array(slots.length * 4);
    let picks = 0;
    for (const [i, { token, row, pos, want }] of slots.entries()) {
      data.set([token, row, pos], i * 4);
      // The nth pick is filed in the nth slot, whichever slot it is.
      if (want) data[4 * picks++ + 3] = i;
    }
    device.queue.writeBuffer(this.#slots, 0, data);
    device.queue.writeBuffer(this.#count, 0, new Uint32Array([slots.length, picks, 0, 0]));

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    for (const { pipeline, group, size } of this.#ops) {
      const [x, y] = size(slots.length, picks);
      if (x * y === 0) continue;
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(x, y);
    }
    pass.end();
    const bytes = picks * CANDIDATES * 8;
    if (picks > 0) encoder.copyBufferToBuffer(this.#best, 0, this.#readback, 0, bytes);
    device.queue.submit([encoder.finish()]);
    if (picks === 0) {
      await device.queue.onSubmittedWorkDone();
      return [];
    }

    await this.#readback.mapAsync(GPUMapMode.READ, 0, bytes);
    const mapped = this.#readback.getMappedRange(0, bytes).slice(0);
    this.#readback.unmap();
    const pairs = new Uint32Array(mapped);
    const values = new Float32Array(mapped);
    return Array.from({ length: picks }, (_, pick) => {
      const from = pick * CANDIDATES * 2;
      return {
        ids: Uint32Array.from({ length: CANDIDATES }, (_unused, i) => pairs[from + 2 * i]),
        logits: Float32Array.from({ length: CANDIDATES }, (_unused, i) => values[from + 2 * i + 1]),
      };
    });
  }

  /** Reads the prefix every row starts from. Its length fixes `shape.prefix`. */
  async readPrefix(tokens: readonly number[]): Promise<void> {
    const { rows, prefix } = this.shape;
    if (tokens.length !== prefix) throw new Error("The prefix doesn't fit its place in the cache");
    for (let start = 0; start < prefix; start += MAX_SLOTS) {
      await this.run(
        tokens
          .slice(start, start + MAX_SLOTS)
          .map((token, i) => ({ token, row: rows, pos: start + i })),
      );
    }
    this.#copyStates((encoder, { live, saved }) => {
      encoder.copyBufferToBuffer(live, rows * HIDDEN * 8, saved, 0, HIDDEN * 8);
    });
  }

  /** Puts a row back to the end of the prefix. Its next position is `shape.prefix`. */
  rewind(row: number): void {
    this.#copyStates((encoder, { live, saved }) => {
      encoder.copyBufferToBuffer(saved, 0, live, row * HIDDEN * 8, HIDDEN * 8);
    });
  }

  #copyStates(
    copy: (encoder: GPUCommandEncoder, state: { live: GPUBuffer; saved: GPUBuffer }) => void,
  ) {
    const encoder = this.#device.createCommandEncoder();
    for (const state of this.#states) copy(encoder, state);
    this.#device.queue.submit([encoder.finish()]);
  }

  destroy(): void {
    this.#device.destroy();
  }
}
