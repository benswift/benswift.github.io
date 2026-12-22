// WGSL for LFM2.5-350M, trimmed and reshaped from borkiss's MIT-licensed runtime
// (https://huggingface.co/spaces/borkiss/lfm2-350m-webgpu-demo, revision
// 787e6fbb), which has separate kernels for prompts, single chats and batches.
//
// Here there is one kind of pass. It takes a list of slots, each a token at a
// position in a row (a conversation), and any mix of rows can share a pass, so
// some conversations read their prompts in the slots that others leave empty.
// Nothing needs subgroups, and everything stays inside WebGPU's default limits.
//
// Shapes are baked in as constants: Safari 26 mishandles `override`.

export const HIDDEN = 1024;
export const HEADS = 16;
export const KV_HEADS = 8;
export const HEAD_DIM = 64;
export const FEED_FORWARD = 4608;
export const VOCAB = 65536;

/** Slots in one pass. */
export const MAX_SLOTS = 64;
/** Slots handled by each matmul workgroup: a pass costs one tile per this many. */
export const TILE_SLOTS = 32;
/** The two best tokens in every run of 64 are read back for sampling. */
export const CANDIDATES = VOCAB / 32;

const KV_WIDTH = KV_HEADS * HEAD_DIM;
const EPS = 1e-5;
const ROPE_THETA = 1e6;

export interface KernelOptions {
  // Whether the device has `shader-f16`. Without it the quantisation scales
  // and the key/value cache are f32.
  half: boolean;
  // Positions every row shares (the prompt prefix), and positions each row
  // has of its own after them.
  prefix: number;
  own: number;
}

const enable = (o: KernelOptions) =>
  o.half ? "enable f16;\nalias Half = f16;" : "alias Half = f32;";

const SLOTS = /* wgsl */ `
struct Slot { token: u32, row: u32, pos: u32, pick: u32 }
@group(0) @binding(9) var<storage, read> slots: array<Slot, ${MAX_SLOTS}>;`;

const COUNT = /* wgsl */ `
@group(0) @binding(8) var<storage, read> count: vec4<u32>;`;

// Where a row's position lives in the cache.
const cacheIndex = ({ prefix, own }: KernelOptions) => /* wgsl */ `
fn cache_index(row: u32, pos: u32) -> u32 {
  return select(${prefix}u + row * ${own}u + pos - ${prefix}u, pos, pos < ${prefix}u);
}`;

// A tree reduction of `red[0..n)` into red[0], for a workgroup of n threads.
const reduce = (n: number, op: (a: string, b: string) => string) => /* wgsl */ `
  workgroupBarrier();
  for (var stride = ${n / 2}u; stride > 0u; stride /= 2u) {
    if (li < stride) { red[li] = ${op("red[li]", "red[li + stride]")}; }
    workgroupBarrier();
  }`;
const add = (a: string, b: string) => `${a} + ${b}`;
const greatest = (a: string, b: string) => `max(${a}, ${b})`;

// 4-bit weights are packed eight to a word, low nibbles of the four bytes
// first, biased by 8. Shift a word right by 4 for the other nibbles.
const LOW_NIBBLES = /* wgsl */ `
fn low(w: u32) -> vec4<f32> {
  return vec4<f32>(f32(w & 15u), f32((w >> 8u) & 15u), f32((w >> 16u) & 15u), f32((w >> 24u) & 15u)) - 8.0;
}`;

/** Each slot's token, looked up in 4-bit weights of shape [VOCAB, HIDDEN]. Dispatch: slots. */
export const embed = (o: KernelOptions) => /* wgsl */ `
${enable(o)}
${SLOTS}
${LOW_NIBBLES}
@group(0) @binding(0) var<storage, read> weights: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<Half>;
@group(0) @binding(2) var<storage, read_write> h: array<vec4<f32>>;

@compute @workgroup_size(${HIDDEN / 8})
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let token = slots[wg.x].token;
  let word = weights[token * ${HIDDEN / 8}u + li];
  let scale = f32(scales[token * ${HIDDEN / 32}u + li / 4u]);
  let at = wg.x * ${HIDDEN / 4}u + 2u * li;
  h[at] = low(word) * scale;
  h[at + 1u] = low(word >> 4u) * scale;
}`;

/**
 * RMS norm of each slot's hidden state. Dispatch: slots; or, with `picked`,
 * only the slots whose next token is wanted, packed together. Dispatch: picks.
 */
export const norm = (o: KernelOptions, picked = false) => /* wgsl */ `
${enable(o)}
${picked ? SLOTS : ""}
@group(0) @binding(0) var<storage, read> x: array<f32>;
@group(0) @binding(1) var<storage, read> w: array<Half>;
@group(0) @binding(2) var<storage, read_write> y: array<f32>;
var<workgroup> red: array<f32, 256>;

@compute @workgroup_size(256)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let src = ${picked ? "slots[wg.x].pick" : "wg.x"} * ${HIDDEN}u;
  let dst = wg.x * ${HIDDEN}u;
  var sum = 0.0;
  for (var i = li; i < ${HIDDEN}u; i += 256u) { sum += x[src + i] * x[src + i]; }
  red[li] = sum;
  ${reduce(256, add)}
  let scale = inverseSqrt(red[0] / ${HIDDEN}.0 + ${EPS});
  for (var i = li; i < ${HIDDEN}u; i += 256u) { y[dst + i] = x[src + i] * scale * f32(w[i]); }
}`;

/**
 * Y = X · Wᵀ for 4-bit weights of shape [outs, ins], one scale per 32 inputs.
 * Each workgroup unpacks a tile of weights once and uses it for TILE_SLOTS
 * slots. `accumulate` adds to Y, for the residual connections.
 * Dispatch: (outs / 64, ⌈rows / TILE_SLOTS⌉).
 */
export const matmul = (
  o: KernelOptions,
  { outs, ins, accumulate = false }: { outs: number; ins: number; accumulate?: boolean },
) => /* wgsl */ `
${enable(o)}
${COUNT}
@group(0) @binding(0) var<storage, read> weights: array<u32>;
@group(0) @binding(1) var<storage, read> scales: array<Half>;
@group(0) @binding(2) var<storage, read> x: array<f32>;
@group(0) @binding(3) var<storage, read_write> y: array<f32>;

var<workgroup> xs: array<array<f32, 32>, ${TILE_SLOTS}>;  // [slot][in]
var<workgroup> ws: array<array<f32, 65>, 32>;             // [in][out], padded
${LOW_NIBBLES}

@compute @workgroup_size(16, ${TILE_SLOTS / 4})
fn main(
  @builtin(workgroup_id) wg: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
  @builtin(local_invocation_index) li: u32,
) {
  // Logits run over the picked slots alone, everything else over all of them.
  let rows = ${outs === VOCAB ? "count.y" : "count.x"};
  let out0 = wg.x * 64u;
  let row0 = wg.y * ${TILE_SLOTS}u;
  var acc: array<vec4<f32>, 4>;

  for (var in0 = 0u; in0 < ${ins}u; in0 += 32u) {
    for (var e = li; e < ${TILE_SLOTS * 8}u; e += ${TILE_SLOTS * 4}u) {
      let row = row0 + e / 8u;
      let i = (e % 8u) * 4u;
      for (var j = i; j < i + 4u; j++) {
        xs[e / 8u][j] = select(0.0, x[min(row, ${MAX_SLOTS - 1}u) * ${ins}u + in0 + j], row < rows);
      }
    }
    for (var e = li; e < 256u; e += ${TILE_SLOTS * 4}u) {
      let out = e / 4u;
      let i = (e % 4u) * 8u;
      let scale = f32(scales[(out0 + out) * ${ins / 32}u + in0 / 32u]);
      let word = weights[(out0 + out) * ${ins / 8}u + (in0 + i) / 8u];
      let lo = low(word) * scale;
      let hi = low(word >> 4u) * scale;
      for (var j = 0u; j < 4u; j++) {
        ws[i + j][out] = lo[j];
        ws[i + 4u + j][out] = hi[j];
      }
    }
    workgroupBarrier();
    for (var i = 0u; i < 32u; i++) {
      let w = vec4<f32>(ws[i][lid.x * 4u], ws[i][lid.x * 4u + 1u], ws[i][lid.x * 4u + 2u], ws[i][lid.x * 4u + 3u]);
      acc[0] += xs[lid.y * 4u][i] * w;
      acc[1] += xs[lid.y * 4u + 1u][i] * w;
      acc[2] += xs[lid.y * 4u + 2u][i] * w;
      acc[3] += xs[lid.y * 4u + 3u][i] * w;
    }
    workgroupBarrier();
  }

  for (var r = 0u; r < 4u; r++) {
    let row = row0 + lid.y * 4u + r;
    if (row >= rows) { continue; }
    for (var j = 0u; j < 4u; j++) {
      let at = row * ${outs}u + out0 + lid.x * 4u + j;
      y[at] = ${accumulate ? "y[at] + " : ""}acc[r][j];
    }
  }
}`;

/**
 * Normalises the queries and keys, rotates them to their positions, and files
 * the keys and values in the cache. Dispatch: slots × (HEADS + KV_HEADS).
 */
export const rotate = (o: KernelOptions) => /* wgsl */ `
${enable(o)}
${SLOTS}
@group(0) @binding(0) var<storage, read> qkv: array<f32>;
@group(0) @binding(1) var<storage, read> qnorm: array<Half>;
@group(0) @binding(2) var<storage, read> knorm: array<Half>;
@group(0) @binding(3) var<storage, read_write> q: array<f32>;
@group(0) @binding(4) var<storage, read_write> keys: array<Half>;
@group(0) @binding(5) var<storage, read_write> values: array<Half>;
var<workgroup> red: array<f32, 32>;
${cacheIndex(o)}

@compute @workgroup_size(32)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let t = wg.x / ${HEADS + KV_HEADS}u;
  let head = wg.x % ${HEADS + KV_HEADS}u;
  let slot = slots[t];
  let angle = f32(slot.pos) * pow(${ROPE_THETA}, -f32(li) / 32.0);
  let c = cos(angle);
  let s = sin(angle);
  // Rows are queries, then keys, then values.
  let src = t * ${(HEADS + 2 * KV_HEADS) * HEAD_DIM}u + head * ${HEAD_DIM}u;
  let a = qkv[src + li];
  let b = qkv[src + 32u + li];
  red[li] = a * a + b * b;
  ${reduce(32, add)}
  let scale = inverseSqrt(red[0] / ${HEAD_DIM}.0 + ${EPS});
  if (head < ${HEADS}u) {
    let na = a * scale * f32(qnorm[li]);
    let nb = b * scale * f32(qnorm[32u + li]);
    let dst = t * ${HEADS * HEAD_DIM}u + head * ${HEAD_DIM}u;
    q[dst + li] = na * c - nb * s;
    q[dst + 32u + li] = nb * c + na * s;
  } else {
    let na = a * scale * f32(knorm[li]);
    let nb = b * scale * f32(knorm[32u + li]);
    let dst = cache_index(slot.row, slot.pos) * ${KV_WIDTH}u + (head - ${HEADS}u) * ${HEAD_DIM}u;
    keys[dst + li] = Half(na * c - nb * s);
    keys[dst + 32u + li] = Half(nb * c + na * s);
    values[dst + li] = Half(qkv[src + ${KV_WIDTH}u + li]);
    values[dst + 32u + li] = Half(qkv[src + ${KV_WIDTH}u + 32u + li]);
  }
}`;

/** Each slot attends to its row's earlier positions. Dispatch: slots × HEADS. */
export const attend = (o: KernelOptions) => /* wgsl */ `
${enable(o)}
${SLOTS}
@group(0) @binding(0) var<storage, read> q: array<vec4<f32>>;
@group(0) @binding(1) var<storage, read> keys: array<vec4<Half>>;
@group(0) @binding(2) var<storage, read> values: array<vec4<Half>>;
@group(0) @binding(3) var<storage, read_write> out: array<vec4<f32>>;
var<workgroup> query: array<vec4<f32>, 16>;
var<workgroup> scores: array<f32, ${o.prefix + o.own}>;
var<workgroup> red: array<f32, 64>;
var<workgroup> parts: array<vec4<f32>, 64>;
${cacheIndex(o)}

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let t = wg.x / ${HEADS}u;
  let head = wg.x % ${HEADS}u;
  let kv = (head / ${HEADS / KV_HEADS}u) * 16u;
  let row = slots[t].row;
  let seen = slots[t].pos + 1u;
  if (li < 16u) { query[li] = q[(t * ${HEADS}u + head) * 16u + li]; }
  workgroupBarrier();

  var best = -3.4e38;
  for (var j = li; j < seen; j += 64u) {
    let at = cache_index(row, j) * ${KV_WIDTH / 4}u + kv;
    var score = 0.0;
    for (var d = 0u; d < 16u; d++) { score += dot(vec4<f32>(keys[at + d]), query[d]); }
    score *= ${1 / Math.sqrt(HEAD_DIM)};
    scores[j] = score;
    best = max(best, score);
  }
  red[li] = best;
  ${reduce(64, greatest)}
  let top = red[0];
  workgroupBarrier();

  var total = 0.0;
  for (var j = li; j < seen; j += 64u) {
    scores[j] = exp(scores[j] - top);
    total += scores[j];
  }
  red[li] = total;
  ${reduce(64, add)}

  // Sixteen threads take a quad of dimensions each, for a quarter of the keys.
  var part = vec4<f32>(0.0);
  for (var j = li / 16u; j < seen; j += 4u) {
    part += scores[j] * vec4<f32>(values[cache_index(row, j) * ${KV_WIDTH / 4}u + kv + li % 16u]);
  }
  parts[li] = part;
  workgroupBarrier();
  if (li < 16u) {
    out[(t * ${HEADS}u + head) * 16u + li] =
      (parts[li] + parts[li + 16u] + parts[li + 32u] + parts[li + 48u]) / red[0];
  }
}`;

/**
 * LFM2's gated short convolution. It looks back two tokens, which come from
 * the row's earlier slots in this pass or else from its saved state. A row's
 * slots are contiguous and in order. Dispatch: HIDDEN / 256.
 */
export const convolve = (o: KernelOptions) => /* wgsl */ `
${enable(o)}
${COUNT}
${SLOTS}
@group(0) @binding(0) var<storage, read> x: array<f32>;       // [slot, 3 × HIDDEN]
@group(0) @binding(1) var<storage, read> w: array<Half>;      // [HIDDEN, 3]
@group(0) @binding(2) var<storage, read_write> y: array<f32>; // [slot, HIDDEN]
@group(0) @binding(3) var<storage, read_write> state: array<vec2<f32>>; // [row, HIDDEN]

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let c = gid.x;
  let w0 = f32(w[c * 3u]);
  let w1 = f32(w[c * 3u + 1u]);
  let w2 = f32(w[c * 3u + 2u]);
  var past = vec2<f32>(0.0);
  for (var t = 0u; t < count.x; t++) {
    let row = slots[t].row;
    if (t == 0u || slots[t - 1u].row != row) { past = state[row * ${HIDDEN}u + c]; }
    let src = t * ${3 * HIDDEN}u + c;
    let now = x[src] * x[src + ${2 * HIDDEN}u];
    y[t * ${HIDDEN}u + c] = x[src + ${HIDDEN}u] * (w0 * past.x + w1 * past.y + w2 * now);
    past = vec2<f32>(past.y, now);
    if (t + 1u == count.x || slots[t + 1u].row != row) { state[row * ${HIDDEN}u + c] = past; }
  }
}`;

/** y = silu(a) · b. Dispatch: ⌈slots × FEED_FORWARD / 256⌉. */
export const swiglu = () => /* wgsl */ `
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read_write> y: array<f32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let v = a[gid.x];
  y[gid.x] = v / (1.0 + exp(-v)) * b[gid.x];
}`;

/**
 * The best two of every 64 tokens as (id, logit bits), so the CPU can sample
 * without reading back the whole vocabulary. Dispatch: (VOCAB / 64, picks).
 */
export const shortlist = () => /* wgsl */ `
@group(0) @binding(0) var<storage, read> logits: array<f32>;
@group(0) @binding(1) var<storage, read_write> best: array<vec2<u32>>;
var<workgroup> vals: array<f32, 64>;
var<workgroup> ids: array<u32, 64>;
var<workgroup> first: u32;

@compute @workgroup_size(64)
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let id = wg.x * 64u + li;
  let v = logits[wg.y * ${VOCAB}u + id];
  for (var place = 0u; place < 2u; place++) {
    vals[li] = select(v, -3.4e38, place == 1u && id == first);
    ids[li] = id;
    workgroupBarrier();
    for (var stride = 32u; stride > 0u; stride /= 2u) {
      if (li < stride && vals[li + stride] > vals[li]) {
        vals[li] = vals[li + stride];
        ids[li] = ids[li + stride];
      }
      workgroupBarrier();
    }
    if (li == 0u) {
      best[wg.y * ${CANDIDATES}u + wg.x * 2u + place] = vec2<u32>(ids[0], bitcast<u32>(vals[0]));
      first = ids[0];
    }
    workgroupBarrier();
  }
}`;
