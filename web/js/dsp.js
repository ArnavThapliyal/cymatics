// Pure DSP: spec/algorithm.md §1-§4. No DOM; runs in browsers, workers and Node.
// Port of cli/src/cymatics/analysis.py. Memory rule (plan phase2): never hold the full spectrogram;
// frames are recomputed from `y` on demand.

export const SR = 22050;
export const N_FFT = 2048;
export const HOP = 512;
export const N_BINS = N_FFT / 2 + 1; // 1025
export const BAND_EDGES = [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000];

/** Bin frequencies f_j = j * SR / N_FFT. */
export const FREQS = (() => {
  const f = new Float64Array(N_BINS);
  for (let j = 0; j < N_BINS; j++) f[j] = (j * SR) / N_FFT;
  return f;
})();

/** Spec `round`: half away from zero (floor(x + 0.5) for x >= 0). */
export function specRound(x) {
  return x >= 0 ? Math.floor(x + 0.5) : -Math.floor(-x + 0.5);
}

/** Spec round2: sign(v) * floor(|v| * 100 + 0.5) / 100. */
export function round2(v) {
  const s = v > 0 ? 1 : v < 0 ? -1 : 0;
  return (s * Math.floor(Math.abs(v) * 100 + 0.5)) / 100;
}

/** 3-decimal rounding, half away from zero (frames.json `t`, §12). */
export function round3(v) {
  const s = v > 0 ? 1 : v < 0 ? -1 : 0;
  return (s * Math.floor(Math.abs(v) * 1000 + 0.5)) / 1000;
}

/** Number of STFT frames K = floor(len / HOP) + 1 (§2). */
export function frameCount(len) {
  return Math.floor(len / HOP) + 1;
}

// ---- FFT (radix-2, in place, precomputed tables) ---------------------------------------------
const LOG2N = Math.log2(N_FFT);
const HANN = new Float64Array(N_FFT);
const COS = new Float64Array(N_FFT / 2);
const SIN = new Float64Array(N_FFT / 2);
const REV = new Uint32Array(N_FFT);
for (let i = 0; i < N_FFT; i++) {
  HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT); // periodic Hann
  let r = 0;
  for (let b = 0; b < LOG2N; b++) r |= ((i >> b) & 1) << (LOG2N - 1 - b);
  REV[i] = r;
}
for (let i = 0; i < N_FFT / 2; i++) {
  COS[i] = Math.cos((2 * Math.PI * i) / N_FFT);
  SIN[i] = -Math.sin((2 * Math.PI * i) / N_FFT);
}
const RE = new Float64Array(N_FFT);
const IM = new Float64Array(N_FFT);

/**
 * Power spectrum of one frame: |FFT(w * frame)|^2 for bins 0..N_FFT/2.
 * The periodic Hann window is applied inside.
 * @param {Float64Array} frame length N_FFT (not modified)
 * @param {Float64Array} [out] optional output of length 1025
 * @returns {Float64Array} 1025 values
 */
export function fftPower(frame, out = new Float64Array(N_BINS)) {
  for (let i = 0; i < N_FFT; i++) {
    const r = REV[i];
    RE[r] = frame[i] * HANN[i];
    IM[r] = 0;
  }
  for (let size = 2; size <= N_FFT; size <<= 1) {
    const half = size >> 1;
    const step = N_FFT / size;
    for (let start = 0; start < N_FFT; start += size) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step];
        const s = SIN[k * step];
        const i = start + k;
        const j = i + half;
        const tr = RE[j] * c - IM[j] * s;
        const ti = RE[j] * s + IM[j] * c;
        RE[j] = RE[i] - tr;
        IM[j] = IM[i] - ti;
        RE[i] += tr;
        IM[i] += ti;
      }
    }
  }
  for (let j = 0; j < N_BINS; j++) out[j] = RE[j] * RE[j] + IM[j] * IM[j];
  return out;
}

const FRAME = new Float64Array(N_FFT);

/**
 * §2 power spectrum of frame k: samples [k*HOP - N_FFT/2, k*HOP + N_FFT/2), zero padded outside y.
 * @param {ArrayLike<number>} y mono signal
 * @param {number} k frame index
 * @param {Float64Array} [out]
 */
export function framePower(y, k, out) {
  const start = k * HOP - N_FFT / 2;
  const n = y.length;
  for (let i = 0; i < N_FFT; i++) {
    const s = start + i;
    FRAME[i] = s >= 0 && s < n ? y[s] : 0;
  }
  return fftPower(FRAME, out);
}

// band bin ranges (contiguous since FREQS is increasing)
const BAND_BINS = BAND_EDGES.slice(0, -1).map((lo, b) => {
  const hi = BAND_EDGES[b + 1];
  let j0 = -1, j1 = -1;
  for (let j = 0; j < N_BINS; j++) {
    if (FREQS[j] >= lo && FREQS[j] < hi) {
      if (j0 < 0) j0 = j;
      j1 = j;
    }
  }
  return [j0, j1];
});

/** §3: 8 band energies of a power spectrum p. */
export function bandEnergies(p) {
  const out = new Float64Array(8);
  for (let b = 0; b < 8; b++) {
    const [j0, j1] = BAND_BINS[b];
    let s = 0;
    for (let j = j0; j <= j1; j++) s += p[j];
    out[b] = s;
  }
  return out;
}

/**
 * §4 onset envelope, streaming over frames (keeps only the previous frame's L).
 * Also returns `kOpen` (§5 step 2): the first frame with sum_j P[k][j] >= 1e-6, 0 if none.
 * @param {ArrayLike<number>} y
 * @param {(done:number,total:number)=>void} [onProgress]
 * @returns {{env: Float64Array, K: number, kOpen: number}}
 */
export function onsetEnvelope(y, onProgress) {
  const K = frameCount(y.length);
  const flux = new Float64Array(K);
  let kOpen = -1;
  const P = new Float64Array(N_BINS);
  let prev = new Float64Array(N_BINS);
  let cur = new Float64Array(N_BINS);
  const every = Math.max(1, Math.floor(K / 100));
  for (let k = 0; k < K; k++) {
    framePower(y, k, P);
    if (kOpen < 0) {
      let e = 0;
      for (let j = 0; j < N_BINS; j++) e += P[j];
      if (e >= 1e-6) kOpen = k;
    }
    for (let j = 0; j < N_BINS; j++) cur[j] = Math.log(1 + 100 * Math.sqrt(P[j]));
    if (k > 0) {
      let s = 0;
      for (let j = 0; j < N_BINS; j++) {
        const d = cur[j] - prev[j];
        if (d > 0) s += d;
      }
      flux[k] = s;
    }
    const t = prev; prev = cur; cur = t;
    if (onProgress && (k % every === 0 || k === K - 1)) onProgress(k + 1, K);
  }
  let mx = 0;
  for (let k = 0; k < K; k++) if (flux[k] > mx) mx = flux[k];
  if (mx > 0) for (let k = 0; k < K; k++) flux[k] /= mx;
  const env = new Float64Array(K);
  for (let k = 0; k < K; k++) {
    const lo = Math.max(0, k - 1), hi = Math.min(K - 1, k + 1);
    let s = 0;
    for (let i = lo; i <= hi; i++) s += flux[i];
    env[k] = s / (hi - lo + 1);
  }
  return { env, K, kOpen: Math.max(0, kOpen) };
}

/** §1.3 peak normalisation (in place on a Float64Array copy). */
export function peakNormalise(y) {
  const out = Float64Array.from(y);
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-9) for (let i = 0; i < out.length; i++) out[i] /= peak;
  return out;
}
