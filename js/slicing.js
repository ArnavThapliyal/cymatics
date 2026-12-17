// Pure: spec/algorithm.md §5. Port of cli/src/cymatics/slicing.py.
import { HOP, SR, frameCount, onsetEnvelope, specRound } from './dsp.js';
import { cosSim, featureVector, paramsFromSpectrum, spectrumAt } from './mapping.js';

/** @typedef {{index:number,t:number,m:number,n:number,a:number,b:number}} Plate */

/** §5 Mode B: t_i = (i + 0.5) * duration / N, N clamped to 1..200. */
export function momentsCount(duration, count) {
  const N = Math.min(Math.max(Math.trunc(count) || 1, 1), 200);
  const out = [];
  for (let i = 0; i < N; i++) out.push(((i + 0.5) * duration) / N);
  return out;
}

/** §5 Mode B plates (no dedup). @returns {Plate[]} */
export function platesCount(y, duration, count, K = frameCount(y.length)) {
  return momentsCount(duration, count).map((t, i) => {
    const { m, n, a, b } = paramsFromSpectrum(spectrumAt(y, K, t, 'count'));
    return { index: i + 1, t, m, n, a, b };
  });
}

/** §5 Mode A step 1-2: onset peaks (k in 1..K-2). */
export function findPeaks(env, sensitivity = 0.5) {
  const K = env.length;
  const W = Math.max(1, specRound((0.1 * SR) / HOP));
  const delta = 0.02 + 0.3 * (1 - sensitivity);
  const out = [];
  for (let k = 1; k <= K - 2; k++) {
    const lo = Math.max(0, k - W), hi = Math.min(K - 1, k + W);
    let mx = -Infinity;
    for (let i = lo; i <= hi; i++) if (env[i] > mx) mx = env[i];
    if (env[k] !== mx) continue;
    const lo3 = Math.max(0, k - 3 * W), hi3 = Math.min(K - 1, k + 3 * W);
    let s = 0;
    for (let i = lo3; i <= hi3; i++) s += env[i];
    if (env[k] >= s / (hi3 - lo3 + 1) + delta) out.push(k);
  }
  return out;
}

/**
 * §5 Mode A.
 * @param {ArrayLike<number>} y
 * @param {number} duration
 * `envelope` (optional) is a cached result of onsetEnvelope(y) so slider changes need no new STFT pass.
 * @param {{sensitivity?:number,dedup?:number,minGap?:number,maxPlates?:number,onProgress?:Function,
 *          envelope?:{env:Float64Array,K:number}}} [opts]
 * @returns {Plate[]}
 */
export function platesAuto(y, duration,
  { sensitivity = 0.5, dedup = 0.02, minGap = 0.4, maxPlates = 60, onProgress, envelope } = {}) {
  const { env, K, kOpen = 0 } = envelope ?? onsetEnvelope(y, onProgress);
  const peaks = findPeaks(env, sensitivity);
  // 6. fallback: only the opening candidate -> Mode B, N = 8
  if (peaks.length === 0) return platesCount(y, duration, 8, K);
  // opening candidate k_open (strength 0), in time order; a peak at the same frame wins via min-gap
  const cands = [[kOpen, 0]].concat(peaks.map((k) => [k, env[k]])).sort((p, q) => p[0] - q[0]);

  // 3. min-gap (closer and strictly stronger replaces the last kept)
  const kept = [];
  for (const [k, s] of cands) {
    const t = (k * HOP) / SR;
    const last = kept[kept.length - 1];
    if (!last || t - (last[0] * HOP) / SR >= minGap) kept.push([k, s]);
    else if (s > last[1]) kept[kept.length - 1] = [k, s];
  }

  // 4. dedup in time order
  let sel = [];
  for (const [k, s] of kept) {
    const t = (k * HOP) / SR;
    const p = spectrumAt(y, K, t, 'auto');
    const prm = paramsFromSpectrum(p);
    const feat = featureVector(p);
    if (sel.some((q) => q.prm.m === prm.m && q.prm.n === prm.n && q.prm.a === prm.a && q.prm.b === prm.b)) continue;
    if (sel.some((q) => 1 - cosSim(feat, q.feat) < dedup)) continue;
    sel.push({ k, t, prm, feat, s });
  }

  // 5. cap: strongest maxPlates (ties -> earlier), then time order
  if (sel.length > maxPlates) {
    const order = sel.map((_, i) => i).sort((i, j) => (sel[j].s - sel[i].s) || (sel[i].k - sel[j].k));
    const keep = order.slice(0, maxPlates).sort((i, j) => i - j);
    sel = keep.map((i) => sel[i]);
  }
  return sel.map((q, i) => ({ index: i + 1, t: q.t, ...q.prm }));
}

/**
 * Analyse a decoded, peak-normalised mono 22050 Hz signal.
 * @returns {{plates: Plate[], duration: number}}
 */
export function analyse(y, { mode = 'auto', count = 16, ...auto } = {}) {
  const duration = y.length / SR;
  if (mode === 'count') return { plates: platesCount(y, duration, count), duration };
  if (mode !== 'auto') throw new Error(`unknown mode ${mode}`);
  return { plates: platesAuto(y, duration, auto), duration };
}
