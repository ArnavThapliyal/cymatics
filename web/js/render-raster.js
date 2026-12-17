// Raster RGBA frame renderer (spec §9).
import { nodalDistance } from './field.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseRGB(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function gaussianBlur2D(src, size, sigma) {
  const rad = Math.max(1, Math.ceil(4 * sigma));
  const kLen = 2 * rad + 1;
  const kernel = new Float64Array(kLen);
  const inv2s2 = 1 / (2 * sigma * sigma);
  let kSum = 0;

  for (let k = -rad; k <= rad; k++) {
    const v = Math.exp(-k * k * inv2s2);
    kernel[k + rad] = v;
    kSum += v;
  }
  for (let i = 0; i < kLen; i++) {
    kernel[i] /= kSum;
  }

  const tmp = new Float64Array(size * size);
  const dst = new Float64Array(size * size);

  // Horizontal pass (zero-padded outside cell).
  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    for (let x = 0; x < size; x++) {
      let acc = 0;
      const kMin = Math.max(-rad, -x);
      const kMax = Math.min(rad, size - 1 - x);
      for (let k = kMin; k <= kMax; k++) {
        acc += src[rowOff + x + k] * kernel[k + rad];
      }
      tmp[rowOff + x] = acc;
    }
  }

  // Vertical pass (zero-padded outside cell).
  for (let y = 0; y < size; y++) {
    const rowOff = y * size;
    const kMin = Math.max(-rad, -y);
    const kMax = Math.min(rad, size - 1 - y);
    for (let x = 0; x < size; x++) {
      let acc = 0;
      for (let k = kMin; k <= kMax; k++) {
        acc += tmp[(y + k) * size + x] * kernel[k + rad];
      }
      dst[rowOff + x] = acc;
    }
  }

  return dst;
}

export function renderFrameRGBA(plate, style, cell) {
  if (!Number.isInteger(cell) || cell < 1) {
    throw new RangeError(`cell must be an integer >= 1, got ${cell}`);
  }

  const scale = cell / 512;
  const T = style.thickness * scale;
  const G = style.glow * scale;
  const nPixels = cell * cell;

  const dist = nodalDistance(plate.m, plate.n, plate.a, plate.b, cell);
  const A = new Float64Array(nPixels);
  const lineScale = 1 - 0.6 * style.grain;
  const lineOffset = T / 2 + 0.5;

  for (let k = 0; k < nPixels; k++) {
    const raw = lineOffset - dist[k];
    A[k] = (raw <= 0 ? 0 : raw >= 1 ? 1 : raw) * lineScale;
  }

  if (style.grain > 0) {
    const count = Math.floor(style.grain * nPixels * 0.12 + 0.5);
    if (count > 0) {
      const sigma = 1.5 * T + 3;
      const invSigma2 = 1 / (sigma * sigma);
      const w = new Float64Array(nPixels);
      for (let k = 0; k < nPixels; k++) {
        const d = dist[k];
        w[k] = Math.exp(-d * d * invSigma2);
      }

      const grainSum = new Float64Array(nPixels);
      const rng = mulberry32(plate.index);
      const maxDraws = 40 * count;
      let accepted = 0;
      let drawn = 0;

      while (accepted < count && drawn < maxDraws) {
        const idx = Math.floor(rng() * nPixels);
        drawn++;
        if (rng() < w[idx]) {
          const u = 0.35 + 0.65 * rng();
          grainSum[idx] += u;
          accepted++;
        }
      }

      for (let k = 0; k < nPixels; k++) {
        const ag = grainSum[k] > 1 ? 1 : grainSum[k];
        if (ag > A[k]) {
          A[k] = ag;
        }
      }
    }
  }

  if (G > 0) {
    const blurred = gaussianBlur2D(A, cell, G / 2);
    for (let k = 0; k < nPixels; k++) {
      const aGlow = 0.8 * blurred[k];
      if (aGlow >= 0.02) {
        A[k] = A[k] + aGlow * (1 - A[k]);
      }
    }
  }

  const [r, g, b] = parseRGB(style.color);
  const rgba = new Uint8ClampedArray(nPixels * 4);
  for (let k = 0; k < nPixels; k++) {
    const p = k * 4;
    rgba[p] = r;
    rgba[p + 1] = g;
    rgba[p + 2] = b;
    rgba[p + 3] = Math.floor(255 * A[k] + 0.5);
  }

  return rgba;
}
