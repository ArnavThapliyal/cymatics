// Pure: spec/algorithm.md §6, §6.1. Port of cli/src/cymatics/mapping.py.
import { FREQS, HOP, N_BINS, N_FFT, SR, bandEnergies, framePower, round2, specRound } from './dsp.js';

/**
 * §6 analysis spectrum p at time t, recomputing the window's frames from y (memory rule).
 * mode 'count' (Mode B): frames k0-2..k0+2; mode 'auto' (Mode A): frames k0+2..k0+6 (clamped).
 * @param {ArrayLike<number>} y
 * @param {number} K frame count
 * @param {number} t seconds
 * @param {'count'|'auto'} [mode]
 */
export function spectrumAt(y, K, t, mode = 'count') {
  const k0 = Math.min(Math.max(specRound((t * SR) / HOP), 0), K - 1);
  let lo, hi;
  if (mode === 'auto') {
    lo = Math.min(K - 1, k0 + 2);
    hi = Math.min(K - 1, k0 + 6);
  } else if (mode === 'count') {
    lo = Math.max(0, k0 - 2);
    hi = Math.min(K - 1, k0 + 2);
  } else {
    throw new Error(`unknown mode ${mode}`);
  }
  const p = new Float64Array(N_BINS);
  const f = new Float64Array(N_BINS);
  for (let k = lo; k <= hi; k++) {
    framePower(y, k, f);
    for (let j = 0; j < N_BINS; j++) p[j] += f[j];
  }
  const n = hi - lo + 1;
  for (let j = 0; j < N_BINS; j++) p[j] /= n;
  return p;
}

function sum(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s;
}

/** Centered width-5 moving average over bins; edges average the bins that exist. */
function smooth5(p) {
  const n = p.length;
  const c = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) c[i + 1] = c[i] + p[i];
  const out = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const lo = Math.max(0, j - 2), hi = Math.min(n - 1, j + 2);
    out[j] = (c[hi + 1] - c[lo]) / (hi - lo + 1);
  }
  return out;
}

// search ranges
let M_J0 = -1, M_J1 = -1, C_J0 = -1, C_J1 = -1;
for (let j = 0; j < N_BINS; j++) {
  if (FREQS[j] >= 40 && FREQS[j] <= 2000) { if (M_J0 < 0) M_J0 = j; M_J1 = j; }
  if (FREQS[j] >= 30 && FREQS[j] < 8000) { if (C_J0 < 0) C_J0 = j; C_J1 = j; }
}

/**
 * §6: plate params for an analysis spectrum.
 * @returns {{m:number,n:number,a:number,b:number}}
 */
export function paramsFromSpectrum(p) {
  if (sum(p) < 1e-6) return { m: 1, n: 2, a: 1.0, b: -1.0 };
  const ps = smooth5(p);

  // 1. m: dominant peak in 40..2000 Hz (ties -> lowest j), parabolic refinement on ln(ps + 1e-12)
  let jmax = M_J0;
  for (let j = M_J0 + 1; j <= M_J1; j++) if (ps[j] > ps[jmax]) jmax = j;
  let delta = 0;
  if (jmax - 1 >= M_J0 && jmax + 1 <= M_J1) {
    const lm = Math.log(ps[jmax - 1] + 1e-12);
    const l0 = Math.log(ps[jmax] + 1e-12);
    const lp = Math.log(ps[jmax + 1] + 1e-12);
    const den = lm - 2 * l0 + lp;
    if (den !== 0) delta = (0.5 * (lm - lp)) / den;
  }
  const f0 = Math.min(Math.max(((jmax + delta) * SR) / N_FFT, 40), 2000);
  const m = 1 + specRound((9 * Math.log(f0 / 40)) / Math.log(2000 / 40));

  // 2. n: spectral centroid of ps over 30 <= f < 8000
  let num = 0, den = 0;
  for (let j = C_J0; j <= C_J1; j++) {
    num += FREQS[j] * ps[j];
    den += ps[j];
  }
  let c = den > 0 ? num / den : 100;
  c = Math.min(Math.max(c, 100), 6000);
  let n = 2 + specRound((10 * Math.log(c / 100)) / Math.log(6000 / 100));
  if (n === m) {
    n = n + 1;
    if (n > 12) n = m - 1;
  }

  // 3. a, b: bass vs treble balance on p (§3)
  const E = bandEnergies(p);
  const bass = E[0] + E[1] + E[2];
  const treble = E[6] + E[7];
  const L = Math.log((bass + 1e-12) / (treble + 1e-12));
  const r = Math.tanh((L - 3) / 3);
  const s = r >= 0 ? 1 : -1;
  const q = 1 - 0.65 * Math.abs(r);
  return { m, n, a: 1.0, b: round2(s * q) };
}

/** §6.1 feature vector over the 8 bands of p (not ps). */
export function featureVector(p) {
  if (sum(p) < 1e-6) return new Float64Array(8);
  const E = bandEnergies(p);
  const tot = sum(E);
  const v = new Float64Array(8);
  for (let b = 0; b < 8; b++) v[b] = Math.log(1 + (E[b] / (tot + 1e-12)) * 1000);
  return v;
}

/** §6.1 cosine similarity; 1 if both norms are 0, 0 if exactly one is 0. */
export function cosSim(u, v) {
  let dot = 0, nu = 0, nv = 0;
  for (let i = 0; i < u.length; i++) {
    dot += u[i] * v[i];
    nu += u[i] * u[i];
    nv += v[i] * v[i];
  }
  nu = Math.sqrt(nu);
  nv = Math.sqrt(nv);
  if (nu === 0 && nv === 0) return 1;
  if (nu === 0 || nv === 0) return 0;
  return dot / (nu * nv);
}
