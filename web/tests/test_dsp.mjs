// Unit tests for js/dsp.js, js/mapping.js, js/slicing.js (spec §1-§6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BAND_EDGES, FREQS, HOP, N_BINS, N_FFT, SR, bandEnergies, fftPower, frameCount, framePower,
  onsetEnvelope, peakNormalise, round2, round3, specRound,
} from '../js/dsp.js';
import { cosSim, featureVector, paramsFromSpectrum, spectrumAt } from '../js/mapping.js';
import { analyse, findPeaks, momentsCount, platesAuto } from '../js/slicing.js';

function rng(seed) { // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function naivePower(frame) {
  const out = new Float64Array(N_BINS);
  for (let j = 0; j < N_BINS; j++) {
    let re = 0, im = 0;
    for (let i = 0; i < N_FFT; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT);
      const ang = (-2 * Math.PI * j * i) / N_FFT;
      re += w * frame[i] * Math.cos(ang);
      im += w * frame[i] * Math.sin(ang);
    }
    out[j] = re * re + im * im;
  }
  return out;
}

test('constants', () => {
  assert.equal(SR, 22050); assert.equal(N_FFT, 2048); assert.equal(HOP, 512); assert.equal(N_BINS, 1025);
  assert.deepEqual(BAND_EDGES, [30, 60, 120, 250, 500, 1000, 2000, 4000, 8000]);
  assert.equal(FREQS[1], SR / N_FFT);
});

test('specRound / round2 / round3 are half away from zero', () => {
  assert.equal(specRound(2.5), 3); assert.equal(specRound(2.49), 2); assert.equal(specRound(0), 0);
  assert.equal(specRound(-2.5), -3);
  for (const [v, e] of [[0.005, 0.01], [-0.005, -0.01], [0.7071, 0.71], [-0.7071, -0.71],
    [0.125, 0.13], [-0.125, -0.13], [0.124, 0.12], [0, 0], [1, 1]]) assert.equal(round2(v), e, `round2(${v})`);
  assert.equal(round3(1.4865), 1.487); assert.equal(round3(-0.0005), -0.001);
});

test('fftPower matches a naive DFT with periodic Hann', () => {
  const r = rng(7);
  const frame = Float64Array.from({ length: N_FFT }, () => r() * 2 - 1);
  const copy = Float64Array.from(frame);
  const got = fftPower(frame);
  const want = naivePower(frame);
  assert.deepEqual(frame, copy, 'input not modified');
  let maxRel = 0;
  for (let j = 0; j < N_BINS; j++) maxRel = Math.max(maxRel, Math.abs(got[j] - want[j]) / (1 + want[j]));
  assert.ok(maxRel < 1e-8, `max rel err ${maxRel}`);
});

test('framePower: centered frames, zero padding, K = floor(len/HOP)+1', () => {
  assert.equal(frameCount(5000), 10); assert.equal(frameCount(0), 1); assert.equal(frameCount(512), 2);
  const r = rng(3);
  const y = Float64Array.from({ length: 5000 }, () => r() * 2 - 1);
  for (const k of [0, 3, 9]) {
    const frame = new Float64Array(N_FFT);
    for (let i = 0; i < N_FFT; i++) {
      const s = k * HOP - N_FFT / 2 + i;
      frame[i] = s >= 0 && s < y.length ? y[s] : 0;
    }
    const want = naivePower(frame);
    const got = framePower(y, k);
    for (let j = 0; j < N_BINS; j += 37) assert.ok(Math.abs(got[j] - want[j]) <= 1e-8 * (1 + want[j]));
  }
});

test('a sine peaks at its bin and lands in the right band', () => {
  const f = 440;
  const y = Float64Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * f * i) / SR));
  const p = framePower(y, 20);
  let jmax = 0;
  for (let j = 1; j < N_BINS; j++) if (p[j] > p[jmax]) jmax = j;
  assert.equal(jmax, Math.round((f * N_FFT) / SR));
  const E = bandEnergies(p);
  assert.equal(E.length, 8);
  assert.ok(E[3] > 0.99 * E.reduce((a, b) => a + b, 0)); // 250-500 Hz
});

test('bandEnergies uses [lo, hi) edges', () => {
  const p = new Float64Array(N_BINS).fill(1);
  const E = bandEnergies(p);
  for (let b = 0; b < 8; b++) {
    let n = 0;
    for (let j = 0; j < N_BINS; j++) if (FREQS[j] >= BAND_EDGES[b] && FREQS[j] < BAND_EDGES[b + 1]) n++;
    assert.equal(E[b], n);
  }
});

test('onsetEnvelope: normalised, smoothed, length K', () => {
  const y = new Float64Array(SR * 2);
  for (let i = SR; i < 2 * SR; i++) y[i] = Math.sin((2 * Math.PI * 300 * i) / SR);
  const { env, K } = onsetEnvelope(y);
  assert.equal(K, frameCount(y.length));
  assert.equal(env.length, K);
  const mx = Math.max(...env);
  assert.ok(mx > 0 && mx <= 1);
  // strong onset at 1.0 s (the abrupt cut at the clip end is a broadband event too, so don't
  // require it to be the global max)
  const k1 = Math.round((1.0 * SR) / HOP);
  const near = Math.max(...env.slice(k1 - 4, k1 + 5));
  assert.ok(near >= 0.3, `env near 1 s = ${near}`);
  assert.ok(Math.max(...env.slice(0, k1 - 8)) === 0, 'silence before the onset has zero flux');
  const silent = onsetEnvelope(new Float64Array(4000));
  assert.ok(silent.env.every((v) => v === 0));
});

test('peakNormalise', () => {
  assert.deepEqual(Array.from(peakNormalise([0.5, -0.25])), [1, -0.5]);
  assert.deepEqual(Array.from(peakNormalise([0, 1e-12])), [0, 1e-12]);
});

test('paramsFromSpectrum ranges, n != m, a = 1, |b| in [0.35, 1]', () => {
  const r = rng(11);
  for (let it = 0; it < 300; it++) {
    const e = 1 + Math.floor(r() * 19);
    const p = Float64Array.from({ length: N_BINS }, () => r() ** e);
    const { m, n, a, b } = paramsFromSpectrum(p);
    assert.ok(Number.isInteger(m) && m >= 1 && m <= 10, `m ${m}`);
    assert.ok(Number.isInteger(n) && n >= 2 && n <= 12, `n ${n}`);
    assert.notEqual(n, m);
    assert.equal(a, 1);
    assert.ok(Math.abs(b) >= 0.35 && Math.abs(b) <= 1 && round2(b) === b);
  }
  assert.deepEqual(paramsFromSpectrum(new Float64Array(N_BINS)), { m: 1, n: 2, a: 1, b: -1 });
});

test('a, b formula (§6.3)', () => {
  const two = (be, te) => {
    const p = new Float64Array(N_BINS);
    p[Math.round((100 * N_FFT) / SR)] = be;
    p[Math.round((3000 * N_FFT) / SR)] = te;
    return p;
  };
  assert.equal(paramsFromSpectrum(two(Math.exp(3.01), 1)).b, 1);
  assert.equal(paramsFromSpectrum(two(Math.exp(2.99), 1)).b, -1);
  assert.equal(paramsFromSpectrum(two(1, Math.exp(3))).b, -0.37);
  assert.equal(paramsFromSpectrum(two(Math.exp(6), 1)).b, 0.5);
  assert.equal(paramsFromSpectrum(two(1, 0)).b, 0.35);
});

test('m increases with frequency', () => {
  const mOf = (f) => {
    const y = Float64Array.from({ length: SR }, (_, i) => Math.sin((2 * Math.PI * f * i) / SR));
    return paramsFromSpectrum(spectrumAt(y, frameCount(y.length), 0.5, 'count')).m;
  };
  assert.ok(mOf(110) < mOf(880));
  assert.equal(mOf(110), 3);
  assert.equal(mOf(880), 8);
});

test('spectrumAt windows: count = k0-2..k0+2, auto = k0+2..k0+6 (clamped)', () => {
  const r = rng(5);
  const y = Float64Array.from({ length: 20 * HOP }, () => r() - 0.5);
  const K = frameCount(y.length);
  const mean = (lo, hi) => {
    const out = new Float64Array(N_BINS);
    for (let k = lo; k <= hi; k++) { const f = framePower(y, k); for (let j = 0; j < N_BINS; j++) out[j] += f[j]; }
    return out.map((v) => v / (hi - lo + 1));
  };
  const close = (a, b) => a.every((v, j) => Math.abs(v - b[j]) <= 1e-9 * (1 + Math.abs(b[j])));
  const t = (k) => (k * HOP) / SR;
  assert.ok(close(spectrumAt(y, K, t(5), 'count'), mean(3, 7)));
  assert.ok(close(spectrumAt(y, K, t(0), 'count'), mean(0, 2)));
  assert.ok(close(spectrumAt(y, K, t(5), 'auto'), mean(7, 11)));
  assert.ok(close(spectrumAt(y, K, t(K - 1), 'auto'), mean(K - 1, K - 1)));
  assert.ok(close(spectrumAt(y, K, 999, 'count'), mean(K - 3, K - 1)));
});

test('featureVector / cosSim', () => {
  assert.deepEqual(Array.from(featureVector(new Float64Array(N_BINS))), new Array(8).fill(0));
  const z = new Float64Array(8);
  const w = Float64Array.from([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(cosSim(z, z), 1, 'two silent moments are the same');
  assert.equal(cosSim(z, w), 0, 'silence never matches sound');
  assert.equal(cosSim(w, z), 0);
  const u = Float64Array.from([1, 0, 0, 0, 0, 0, 0, 0]);
  const v = Float64Array.from([0, 1, 0, 0, 0, 0, 0, 0]);
  assert.equal(cosSim(u, v), 0);
  assert.ok(Math.abs(cosSim(u, u) - 1) < 1e-12);
});

test('momentsCount: Mode B times and clamping', () => {
  assert.deepEqual(momentsCount(8, 4), [1, 3, 5, 7]);
  assert.equal(momentsCount(1, 0).length, 1);
  assert.equal(momentsCount(1, 500).length, 200);
});

test('Mode A: steady tone and silence fall back to Mode B N=8', () => {
  const tone = Float64Array.from({ length: SR * 2 }, (_, i) => Math.sin((2 * Math.PI * 220 * i) / SR));
  const pt = platesAuto(tone, 2);
  assert.equal(pt.length, 8);
  pt.forEach((p, i) => assert.ok(Math.abs(p.t - ((i + 0.5) * 2) / 8) < 1e-12));
  const sil = analyse(new Float64Array(SR * 2), { mode: 'auto' }).plates;
  assert.equal(sil.length, 8);
  assert.ok(sil.every((p) => p.m === 1 && p.n === 2 && p.a === 1 && p.b === -1));
});

test('Mode A: opening plate, min-gap, maxPlates, no duplicate params', () => {
  // 1 kHz / 200 Hz alternating bursts every 0.6 s -> many onsets
  const y = new Float64Array(SR * 6);
  for (let i = 0; i < y.length; i++) {
    const seg = Math.floor(i / (0.6 * SR));
    const f = [200, 1000, 3000][seg % 3];
    y[i] = Math.sin((2 * Math.PI * f * i) / SR);
  }
  const plates = platesAuto(y, 6);
  assert.equal(plates[0].t, 0);
  for (let i = 1; i < plates.length; i++) assert.ok(plates[i].t - plates[i - 1].t >= 0.4);
  const keys = plates.map((p) => `${p.m},${p.n},${p.a},${p.b}`);
  assert.equal(new Set(keys).size, keys.length);
  const capped = platesAuto(y, 6, { maxPlates: 2, dedup: 0 });
  assert.equal(capped.length, 2);
  assert.deepEqual(capped.map((p) => p.index), [1, 2]);
  assert.ok(capped[0].t < capped[1].t);
});

test('onsetEnvelope kOpen = first frame with energy >= 1e-6 (0 if none)', () => {
  const y = new Float64Array(SR + 10);
  y.fill(1, SR);
  const { kOpen } = onsetEnvelope(y);
  const energy = (k) => framePower(y, k).reduce((a, b) => a + b, 0);
  assert.ok(energy(kOpen) >= 1e-6);
  for (let k = 0; k < kOpen; k++) assert.ok(energy(k) < 1e-6, `frame ${k}`);
  assert.equal(onsetEnvelope(new Float64Array(4000)).kOpen, 0);
});

test('Mode A: leading silence -> opening plate at the start of the sound, >= 2 plates', () => {
  // 1 s silence, 1.5 s 220 Hz, 1.5 s 2500 Hz, quantised like a 16-bit WAV (int16 / 32768)
  const n = SR * 4;
  const y = new Float64Array(n);
  for (let i = SR; i < n; i++) {
    const f = i < 2.5 * SR ? 220 : 2500;
    const tt = (i - (i < 2.5 * SR ? SR : 2.5 * SR)) / SR;
    y[i] = Math.trunc(0.8 * Math.sin(2 * Math.PI * f * tt) * 32000) / 32768;
  }
  const yn = peakNormalise(y);
  const plates = analyse(yn, { mode: 'auto' }).plates;
  assert.ok(plates.length >= 2, JSON.stringify(plates));
  assert.ok(Math.abs(plates[0].t - 1.0) <= 0.06, `opening t ${plates[0].t}`);
  assert.equal(plates[0].index, 1);
  assert.ok(plates.slice(1).some((p) => Math.abs(p.t - 2.5) <= 0.1), JSON.stringify(plates));
  assert.notDeepEqual([plates[0].m, plates[0].n], [plates[1].m, plates[1].n]);
});

test('Mode A default dedup is 0.02', () => {
  const y = new Float64Array(SR * 6);
  for (let i = 0; i < y.length; i++) {
    const seg = Math.floor(i / (0.6 * SR));
    y[i] = Math.sin((2 * Math.PI * [200, 1000, 3000][seg % 3] * i) / SR);
  }
  assert.deepEqual(platesAuto(y, 6), platesAuto(y, 6, { dedup: 0.02 }));
});

test('preview background auto-pick by relative luminance (UI helper, no DOM needed)', async () => {
  const { previewBgFor, relativeLuminance } = await import('../js/ui.js');
  assert.ok(Math.abs(relativeLuminance('#FFFFFF') - 1) < 1e-12);
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(previewBgFor('#111111'), 'light'); // Obsidian Ink
  assert.equal(previewBgFor('#E8D9B0'), 'dark'); // Classic Sand
  assert.equal(previewBgFor('#00F0FF'), 'dark'); // Neon Resonance
  assert.equal(previewBgFor('#000080'), 'light');
  assert.equal(previewBgFor('#ffffff'), 'dark');
});

test('findPeaks: sensitivity raises or keeps the peak count', () => {
  const r = rng(9);
  const env = Float64Array.from({ length: 400 }, () => r() ** 4);
  assert.ok(findPeaks(env, 1).length >= findPeaks(env, 0).length);
});
