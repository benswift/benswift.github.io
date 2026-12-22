// Compact binary lexicon and built-in out-of-vocabulary English G2P runtime (PLX2 format).
// Lossless lookup for the complete US lexicon with low memory usage and optional WebAssembly acceleration.

const US_TAUS = new Set("AIOWYiuæɑəɛɪɹʊʌ");
const SUFFIX_RULES = [
  ["ness", "nəs"], ["less", "ləs"], ["ment", "mənt"], ["ly", "li"], ["ful", "fəl"],
  ["ship", "ʃɪp"], ["like", "lIk"], ["hood", "hʊd"], ["ward", "wəɹd"], ["wards", "wəɹdz"],
  ["wise", "wIz"], ["able", "əbəl"], ["ist", "ɪst"], ["ism", "ɪzəm"], ["est", "əst"],
  ["er", "əɹ"], ["ers", "əɹz"], ["ing", "ɪŋ"], ["ings", "ɪŋz"], ["ed", "d"],
];
const PREFIX_RULES = [
  ["un", "ʌn"], ["non", "nɑn"], ["re", "ɹi"], ["pre", "pɹi"], ["dis", "dɪs"],
  ["mis", "mɪs"], ["over", "ˌOvəɹ"], ["under", "ˌʌndəɹ"], ["out", "ˌWt"],
  ["sub", "sʌb"], ["anti", "ˌænti"], ["semi", "sˌɛmi"], ["super", "sˌupəɹ"],
  ["inter", "ˌɪntəɹ"], ["multi", "mˌʌlti"], ["post", "pˌOst"], ["auto", "ˌɔtO"],
];

function _s(st) {
  if (!st) return null;
  const c = st[st.length - 1];
  return "ptkfθ".includes(c) ? st + "s" : "szʃʒʧʤ".includes(c) ? st + "ᵻz" : st + "z";
}
function _ed(st) {
  if (!st) return null;
  const c = st[st.length - 1];
  if ("pkfθʃsʧ".includes(c)) return st + "t";
  if (c === "d") return st + "ᵻd";
  if (c !== "t") return st + "d";
  if (st.length < 2) return st + "ɪd";
  return US_TAUS.has(st[st.length - 2]) ? st.slice(0, -1) + "ɾᵻd" : st + "ᵻd";
}
function _ing(st) {
  if (!st) return null;
  return st.length > 1 && st[st.length - 1] === "t" && US_TAUS.has(st[st.length - 2]) ? st.slice(0, -1) + "ɾɪŋ" : st + "ɪŋ";
}

const DEC = new TextDecoder();

function f16ToF32(h) {
  const s = (h & 0x8000) >> 15, e = (h >> 10) & 0x1f, f = h & 0x3ff;
  if (e === 0) return (s ? -1 : 1) * (f / 1024) * 6.103515625e-5;
  if (e === 31) return f ? NaN : (s ? -Infinity : Infinity);
  return (s ? -1 : 1) * (1 + f / 1024) * Math.pow(2, e - 15);
}
function erf(x) {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
function gelu(x) { return 0.5 * x * (1 + erf(x * 0.7071067811865475)); }

function nnKey(w, loCap) {
  if (loCap && w.length >= 2) {
    const lo = w.toLowerCase(), cap = w[0].toUpperCase() + w.slice(1).toLowerCase();
    if (w === cap && w !== lo) return lo;
  }
  return w;
}

class CompactG2P {
  constructor(dim, blocks, chars, phons, w, dilMode = 0, wasmBytes = null) {
    this.D = dim; this.blocks = blocks; this.phons = phons; this.w = w; this.dilMode = dilMode;
    this.c2i = new Map();
    for (let i = 0; i < chars.length; i++) this.c2i.set(chars[i], i + 3);
    this.cache = new Map();
    this._cap = 0;
    this._e = null; this._h = null; this._dw = null;
    this._mid = new Float32Array(2 * dim);
    this._tmp = new Float32Array(dim);
    this._wasm = null;
    if (wasmBytes) {
      const inst = new WebAssembly.Instance(new WebAssembly.Module(wasmBytes), {});
      const ex = inst.exports;
      const flat = [];
      flat.push(w.emb, w.upW, w.upB);
      for (const b of w.blks) flat.push(b.dww, b.dwb, b.lng, b.lnb, b.pw1w, b.pw1b, b.pw2w, b.pw2b);
      flat.push(w.ng, w.nb, w.outW, w.outB);
      let nFloats = 0; for (const a of flat) nFloats += a.length;
      const wPtr = ex.plx2_alloc(nFloats * 4);
      const idsPtr = ex.plx2_alloc(128 * 4);
      const outPtr = ex.plx2_alloc(256 * 4);
      const f32 = new Float32Array(ex.memory.buffer, wPtr, nFloats);
      let off = 0; for (const a of flat) { f32.set(a, off); off += a.length; }
      ex.plx2_init(dim, blocks, chars.length, phons.length, dilMode, wPtr);
      this._wasm = { ex, idsPtr, outPtr };
    }
  }
  predict(word) {
    if (word.length < 2 || !/[aeiouy]/i.test(word)) return undefined;
    const hit = this.cache.get(word);
    if (hit !== undefined) return hit;
    const ids = [1];
    for (const ch of word) {
      const id = this.c2i.get(ch);
      if (id === undefined) return undefined;
      ids.push(id);
    }
    ids.push(2);
    const L = ids.length;
    if (this._wasm && L <= 128) {
      const { ex, idsPtr, outPtr } = this._wasm;
      const iBuf = new Int32Array(ex.memory.buffer, idsPtr, L);
      for (let i = 0; i < L; i++) iBuf[i] = ids[i];
      const nOut = ex.plx2_predict(idsPtr, L, outPtr);
      const oBuf = new Int32Array(ex.memory.buffer, outPtr, nOut);
      let out = ""; for (let i = 0; i < nOut; i++) out += this.phons[oBuf[i]];
      if (this.cache.size > 4096) this.cache.clear();
      this.cache.set(word, out);
      return out;
    }
    const D = this.D, D2 = 2 * D, T = 2 * L, w = this.w;
    if (L > this._cap) {
      this._cap = Math.max(L, 32);
      this._e = new Float32Array(this._cap * D);
      this._h = new Float32Array(2 * this._cap * D);
      this._dw = new Float32Array(2 * this._cap * D);
    }
    const e = this._e, h = this._h, dwOut = this._dw, mid = this._mid, tmp = this._tmp;
    for (let t = 0; t < L; t++) e.set(w.emb.subarray(ids[t] * D, (ids[t] + 1) * D), t * D);
    const upW = w.upW, upB = w.upB;
    for (let t = 0; t < L; t++) {
      const tL = t > 0 ? (t - 1) * D : -1, tC = t * D, tR = t + 1 < L ? (t + 1) * D : -1;
      for (let oc = 0; oc < D2; oc++) {
        let s0 = upB[oc], s1 = 0;
        const row = oc * 3 * D;
        if (tL >= 0) {
          for (let ic = 0, wi = row; ic < D; ic += 2, wi += 6) {
            s0 += e[tL + ic] * upW[wi]; s1 += e[tL + ic + 1] * upW[wi + 3];
          }
        }
        for (let ic = 0, wi = row + 1; ic < D; ic += 2, wi += 6) {
          s0 += e[tC + ic] * upW[wi]; s1 += e[tC + ic + 1] * upW[wi + 3];
        }
        if (tR >= 0) {
          for (let ic = 0, wi = row + 2; ic < D; ic += 2, wi += 6) {
            s0 += e[tR + ic] * upW[wi]; s1 += e[tR + ic + 1] * upW[wi + 3];
          }
        }
        h[(2 * t + (oc & 1)) * D + (oc >> 1)] = gelu(s0 + s1);
      }
    }
    for (let bi = 0; bi < this.blocks; bi++) {
      const b = w.blks[bi];
      const dil = this.dilMode ? (1 << (bi % 3)) : ((bi & 1) ? 2 : 1);
      const dww = b.dww, dwb = b.dwb, lng = b.lng, lnb = b.lnb, pw1w = b.pw1w, pw1b = b.pw1b, pw2w = b.pw2w, pw2b = b.pw2b;
      for (let t = 0; t < T; t++) {
        const off = t * D;
        for (let c = 0; c < D; c++) {
          let s = dwb[c]; const w0 = c * 5;
          let ti = t - 2 * dil;
          if (ti >= 0 && ti < T) s += h[ti * D + c] * dww[w0];
          ti += dil; if (ti >= 0 && ti < T) s += h[ti * D + c] * dww[w0 + 1];
          ti += dil; s += h[ti * D + c] * dww[w0 + 2];
          ti += dil; if (ti >= 0 && ti < T) s += h[ti * D + c] * dww[w0 + 3];
          ti += dil; if (ti >= 0 && ti < T) s += h[ti * D + c] * dww[w0 + 4];
          dwOut[off + c] = s;
        }
      }
      for (let t = 0; t < T; t++) {
        const off = t * D;
        let mu = 0; for (let c = 0; c < D; c++) mu += dwOut[off + c]; mu /= D;
        let va = 0; for (let c = 0; c < D; c++) { const d = dwOut[off + c] - mu; va += d * d; }
        const rs = 1 / Math.sqrt(va / D + 1e-5);
        for (let c = 0; c < D; c++) dwOut[off + c] = (dwOut[off + c] - mu) * rs * lng[c] + lnb[c];
        for (let o = 0; o < D2; o++) {
          let s0 = pw1b[o], s1 = 0, s2 = 0, s3 = 0; const r = o * D;
          for (let c = 0; c < D; c += 4) {
            s0 += dwOut[off + c] * pw1w[r + c];
            s1 += dwOut[off + c + 1] * pw1w[r + c + 1];
            s2 += dwOut[off + c + 2] * pw1w[r + c + 2];
            s3 += dwOut[off + c + 3] * pw1w[r + c + 3];
          }
          mid[o] = gelu((s0 + s1) + (s2 + s3));
        }
        for (let o = 0; o < D; o++) {
          let s0 = pw2b[o], s1 = 0, s2 = 0, s3 = 0; const r = o * D2;
          for (let c = 0; c < D2; c += 4) {
            s0 += mid[c] * pw2w[r + c];
            s1 += mid[c + 1] * pw2w[r + c + 1];
            s2 += mid[c + 2] * pw2w[r + c + 2];
            s3 += mid[c + 3] * pw2w[r + c + 3];
          }
          h[off + o] += (s0 + s1) + (s2 + s3);
        }
      }
    }
    const V = this.phons.length + 1, outW = w.outW, outB = w.outB, ng = w.ng, nb = w.nb;
    let prev = 0, out = "";
    for (let t = 0; t < T; t++) {
      const off = t * D;
      let mu = 0; for (let c = 0; c < D; c++) mu += h[off + c]; mu /= D;
      let va = 0; for (let c = 0; c < D; c++) { const d = h[off + c] - mu; va += d * d; }
      const rs = 1 / Math.sqrt(va / D + 1e-5);
      for (let c = 0; c < D; c++) tmp[c] = (h[off + c] - mu) * rs * ng[c] + nb[c];
      let bestI = 0, bestV = -1e30;
      for (let v = 0; v < V; v++) {
        let s0 = outB[v], s1 = 0, s2 = 0, s3 = 0; const r = v * D;
        for (let c = 0; c < D; c += 4) {
          s0 += tmp[c] * outW[r + c];
          s1 += tmp[c + 1] * outW[r + c + 1];
          s2 += tmp[c + 2] * outW[r + c + 2];
          s3 += tmp[c + 3] * outW[r + c + 3];
        }
        const s = (s0 + s1) + (s2 + s3);
        if (s > bestV) { bestV = s; bestI = v; }
      }
      if (bestI !== 0 && bestI !== prev) out += this.phons[bestI - 1];
      prev = bestI;
    }
    if (this.cache.size > 4096) this.cache.clear();
    this.cache.set(word, out);
    return out;
  }
}

export class Plx2Lex {
  constructor(lazy, jsons, nn, loCap) {
    this.z = lazy;
    this.j = jsons;
    this.nn = nn;
    this.loCap = loCap;
    this.bcache = new Map();
    this.rcache = new Map();
  }
  _decodeBlock(bi) {
    let blk = this.bcache.get(bi);
    if (blk !== undefined) return blk;
    const z = this.z;
    const i0 = bi << 5, i1 = Math.min(i0 + 32, z.N), cnt = i1 - i0;
    const ks = new Array(cnt), moffs = new Int32Array(cnt), pidxs = new Int32Array(cnt);
    let kp = z.bkoff[bi], mp = z.bmoff[bi], pi = z.bpoff[bi], prevK = "";
    const ksufs = z.ksufs, plens = z.plens, modes = z.modes, mids = z.mids;
    for (let j = 0; j < cnt; j++) {
      const i = i0 + j;
      let ke = kp; while (ksufs[ke] !== 0) ke++;
      let suf = "", ascii = true;
      for (let q = kp; q < ke; q++) if (ksufs[q] >= 128) { ascii = false; break; }
      if (ascii) { for (let q = kp; q < ke; q++) suf += String.fromCharCode(ksufs[q]); }
      else suf = DEC.decode(ksufs.subarray(kp, ke));
      kp = ke + 1;
      const pl = plens[i];
      const k = pl ? prevK.slice(0, pl) + suf : suf;
      ks[j] = k; prevK = k;

      const md = modes[i];
      moffs[j] = mp;
      if (md === 255) { pidxs[j] = -1; mp += 2; }
      else if (md === 254) { pidxs[j] = -1; while (mids[mp++] !== 0) {} }
      else { pidxs[j] = pi++; mp += md; }
    }
    blk = { ks, moffs, pidxs, i0 };
    if (this.bcache.size > 512) this.bcache.clear();
    this.bcache.set(bi, blk);
    return blk;
  }
  rawExact(w) {
    const z = this.z, HL = z.headLo, HK = z.headK;
    const wl = w.toLowerCase();
    let lo = 0, hi = HL.length - 1, bi = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      const xl = HL[m];
      if (xl < wl || (xl === wl && HK[m] <= w)) { bi = m; lo = m + 1; }
      else hi = m - 1;
    }
    if (bi < 0) return undefined;
    const blk = this._decodeBlock(bi);
    const ks = blk.ks;
    for (let j = 0; j < ks.length; j++) {
      if (ks[j] !== w) continue;
      const i = blk.i0 + j, md = z.modes[i], mp = blk.moffs[j], mids = z.mids, alpha = z.alpha;
      if (md === 255) {
        const jidx = mids[mp] | (mids[mp + 1] << 8);
        let obj = this.j[jidx];
        if (typeof obj === "string") obj = this.j[jidx] = JSON.parse(obj);
        return obj;
      }
      if (md === 254) {
        let s = "", q = mp;
        while (true) { const b = mids[q++]; if (b === 0) break; s += alpha[b - 1]; }
        return s;
      }
      const pi = blk.pidxs[j], pre = z.pres[pi], suf = z.sufs[pi];
      let mid = "";
      for (let q = 0; q < md; q++) mid += alpha[mids[mp + q] - 1];
      const pr = this.nn.predict(nnKey(w, this.loCap));
      return pr.slice(0, pre) + mid + (suf ? pr.slice(pr.length - suf) : "");
    }
    return undefined;
  }
  plain(w) {
    const v = this.rawExact(w);
    return typeof v === "string" ? v : undefined;
  }
  morph(w) {
    const n = w.length;
    if (n >= 3 && w.endsWith("s")) {
      if (!w.endsWith("ss")) { const b = this.plain(w.slice(0, -1)); if (b) return _s(b); }
      if (w.endsWith("'s") || (n > 4 && w.endsWith("es") && !w.endsWith("ies"))) { const b = this.plain(w.slice(0, -2)); if (b) return _s(b); }
      if (n > 4 && w.endsWith("ies")) { const b = this.plain(w.slice(0, -3) + "y"); if (b) return _s(b); }
    }
    if (n >= 4 && w.endsWith("d")) {
      if (!w.endsWith("dd")) { const b = this.plain(w.slice(0, -1)); if (b) return _ed(b); }
      if (n > 4 && w.endsWith("ed") && !w.endsWith("eed")) { const b = this.plain(w.slice(0, -2)); if (b) return _ed(b); }
      if (n > 5 && w.endsWith("ied")) { const b = this.plain(w.slice(0, -3) + "y"); if (b) return _ed(b); }
    }
    if (n >= 5 && w.endsWith("ing")) {
      if (n > 5) { const b = this.plain(w.slice(0, -3)); if (b) return _ing(b); }
      const b2 = this.plain(w.slice(0, -3) + "e"); if (b2) return _ing(b2);
      if (n > 6 && w[n - 4] === w[n - 5]) { const b3 = this.plain(w.slice(0, -4)); if (b3) return _ing(b3); }
    }
    for (let i = 0; i < SUFFIX_RULES.length; i++) {
      const [suf, psuf] = SUFFIX_RULES[i];
      if (n > suf.length + 2 && w.endsWith(suf)) {
        const bk = w.slice(0, -suf.length);
        const b = this.plain(bk); if (b) return b + psuf;
        if (bk.endsWith("i") && (suf === "ness" || suf === "ly" || suf === "less" || suf === "ful" || suf === "ment" || suf === "est" || suf === "er")) {
          const b2 = this.plain(bk.slice(0, -1) + "y"); if (b2) return b2 + psuf;
        }
      }
    }
    for (let i = 0; i < PREFIX_RULES.length; i++) {
      const [pre, ppre] = PREFIX_RULES[i];
      if (n > pre.length + 2 && w.startsWith(pre)) {
        const b = this.plain(w.slice(pre.length)); if (b) return ppre + b;
      }
    }
    return undefined;
  }
  raw(w) {
    const v = this.rawExact(w);
    if (v !== undefined) return v;
    const m = this.morph(w);
    if (m !== undefined) return m;
    return this.nn.predict(nnKey(w, this.loCap));
  }
  get(w) {
    const hit = this.rcache.get(w);
    if (hit !== undefined) return hit;
    let v = this.rawExact(w);
    if (v !== undefined) { this.rcache.set(w, v); return v; }
    let twin = null;
    if (w.length >= 2) {
      const lo = w.toLowerCase(), cap = w[0].toUpperCase() + w.slice(1).toLowerCase();
      if (w === cap && w !== lo) twin = lo;
      else if (w === lo && w !== cap) twin = cap;
      if (twin !== null) {
        v = this.rawExact(twin);
        if (v !== undefined) { this.rcache.set(w, v); return v; }
      }
    }
    if (twin !== null && w[0] !== w[0].toLowerCase()) {
      v = this.morph(twin);
      if (v === undefined) v = this.morph(w);
    } else {
      v = this.morph(w);
      if (v === undefined && twin !== null) v = this.morph(twin);
    }
    if (v === undefined) v = this.nn.predict(nnKey(w, this.loCap));
    if (v !== undefined) {
      if (this.rcache.size > 4096) this.rcache.clear();
      this.rcache.set(w, v);
    }
    return v;
  }
  has(w) {
    if (this.rawExact(w) !== undefined) return true;
    // Let ALL-CAPS acronyms and vowelless tokens spell out cleanly through misaki_lite.
    if (w.length > 1 && w === w.toUpperCase() && w !== w.toLowerCase()) return false;
    if (!/[aeiouy]/i.test(w)) return false;
    return w.length >= 2 && /^[A-Za-z'][A-Za-z']*$/.test(w);
  }
}

export function parsePlx2(bytes, opts = {}) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8[0] !== 80 || u8[1] !== 76 || u8[2] !== 88 || u8[3] !== 50) throw new Error("not a PLX2 lexicon");
  const flags = dv.getUint32(4, true);
  const ver = (flags >> 8) & 0xff;
  if (ver !== 2) throw new Error(`unsupported PLX2 version ${ver}`);
  const qEmb = !!(flags & 1), loCap = !!(flags & 2), dilMode = (flags >> 2) & 1;
  const dim = dv.getUint32(8, true), blocks = dv.getUint32(12, true);
  const nChars = dv.getUint32(16, true), nPhons = dv.getUint32(20, true), N = dv.getUint32(24, true);
  const cLen = dv.getUint32(28, true), pLen = dv.getUint32(32, true), aLen = dv.getUint32(36, true);
  const nnLen = dv.getUint32(40, true), kLen = dv.getUint32(44, true), nPatch = dv.getUint32(48, true);
  const midLen = dv.getUint32(52, true), jLen = dv.getUint32(56, true);
  let off = 60;
  const chars = [...DEC.decode(u8.subarray(off, off + cLen))]; off += cLen;
  const phons = [...DEC.decode(u8.subarray(off, off + pLen))]; off += pLen;
  const alpha = [...DEC.decode(u8.subarray(off, off + aLen))]; off += aLen;

  let p = off;
  const readF16 = (n) => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++, p += 2) out[i] = f16ToF32(u8[p] | (u8[p + 1] << 8));
    return out;
  };
  const readQi8 = (R, C) => {
    const sc = readF16(R), out = new Float32Array(R * C);
    for (let r = 0; r < R; r++) {
      const s = sc[r], base = r * C;
      for (let c = 0; c < C; c++) out[base + c] = ((u8[p++] << 24) >> 24) * s;
    }
    return out;
  };
  const D = dim, V = nPhons + 1;
  const w = {
    emb: qEmb ? readQi8(nChars + 3, D) : readF16((nChars + 3) * D),
    upW: readQi8(2 * D, 3 * D), upB: readF16(2 * D), blks: [],
  };
  for (let i = 0; i < blocks; i++) {
    w.blks.push({
      dww: readF16(D * 5), dwb: readF16(D), lng: readF16(D), lnb: readF16(D),
      pw1w: readQi8(2 * D, D), pw1b: readF16(2 * D), pw2w: readQi8(D, 2 * D), pw2b: readF16(D),
    });
  }
  w.ng = readF16(D); w.nb = readF16(D); w.outW = readQi8(V, D); w.outB = readF16(V);
  off += nnLen;

  const plens = u8.subarray(off, off + N); off += N;
  const ksufs = u8.subarray(off, off + kLen); off += kLen;
  const modes = u8.subarray(off, off + N); off += N;
  const pres = u8.subarray(off, off + nPatch); off += nPatch;
  const sufs = u8.subarray(off, off + nPatch); off += nPatch;
  const mids = u8.subarray(off, off + midLen); off += midLen;
  const jsons = jLen ? DEC.decode(u8.subarray(off, off + jLen)).split("\n") : [];

  const nBlk = (N + 31) >> 5;
  const bkoff = new Uint32Array(nBlk), bmoff = new Uint32Array(nBlk), bpoff = new Uint32Array(nBlk);
  const headK = new Array(nBlk), headLo = new Array(nBlk);
  let kp = 0, mp = 0, pi = 0;
  for (let i = 0; i < N; i++) {
    if ((i & 31) === 0) {
      const bi = i >> 5;
      bkoff[bi] = kp; bmoff[bi] = mp; bpoff[bi] = pi;
      let ke = kp; while (ksufs[ke] !== 0) ke++;
      let k = "", ascii = true;
      for (let q = kp; q < ke; q++) if (ksufs[q] >= 128) { ascii = false; break; }
      if (ascii) { for (let q = kp; q < ke; q++) k += String.fromCharCode(ksufs[q]); }
      else k = DEC.decode(ksufs.subarray(kp, ke));
      headK[bi] = k; headLo[bi] = k.toLowerCase();
      kp = ke + 1;
    } else {
      while (ksufs[kp++] !== 0) {}
    }
    const md = modes[i];
    if (md === 255) mp += 2;
    else if (md === 254) { while (mids[mp++] !== 0) {} }
    else { pi++; mp += md; }
  }
  return new Plx2Lex({ N, alpha, plens, ksufs, modes, pres, sufs, mids, bkoff, bmoff, bpoff, headK, headLo }, jsons, new CompactG2P(D, blocks, chars, phons, w, dilMode, opts.wasmBytes || null), loCap);
}
