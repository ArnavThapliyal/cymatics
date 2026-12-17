// Browser only: decode an audio file to mono 22050 Hz, peak-normalised (spec §1).
import { SR } from './dsp.js';

function decodeCompat(ctx, arrayBuffer) {
  // Promise form (modern) with a callback fallback (old WebKit).
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(arrayBuffer, resolve, (e) => reject(e || new Error('decode failed')));
    if (p && typeof p.then === 'function') p.then(resolve, (e) => reject(e || new Error('decode failed')));
  });
}

/**
 * Decode, mix to mono by averaging channels, resample to 22050 Hz, peak-normalise.
 * Decoding happens on an OfflineAudioContext at 22050 Hz, so the decoder resamples once (no hardware
 * AudioContext, no 48 kHz intermediate: about half the peak memory for long tracks). Channels are averaged
 * manually, which is exact for any channel count (the "speakers" down-mix is not, for > 2 channels).
 * If a browser ever returns a buffer at another rate, it is rendered through
 * OfflineAudioContext(1, ceil(duration * 22050), 22050) as in the spec.
 * Note: `arrayBuffer` is detached by decodeAudioData.
 * @param {ArrayBuffer} arrayBuffer encoded file bytes (.wav, .mp3, ...)
 * @returns {Promise<Float64Array>}
 */
export async function decodeToMono22050(arrayBuffer) {
  const Ctx = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Ctx) throw new Error('This browser does not support the Web Audio API.');
  let decoded;
  try {
    decoded = await decodeCompat(new Ctx(1, 1, SR), arrayBuffer);
  } catch (e) {
    throw new Error(`Could not decode this file as audio${e && e.message ? ` (${e.message})` : ''}.`);
  }

  if (decoded.sampleRate !== SR) {
    const C = decoded.numberOfChannels;
    const monoIn = new Ctx(1, 1, decoded.sampleRate).createBuffer(1, decoded.length, decoded.sampleRate);
    const dst = monoIn.getChannelData(0);
    for (let c = 0; c < C; c++) {
      const src = decoded.getChannelData(c);
      for (let i = 0; i < dst.length; i++) dst[i] += src[i] / C;
    }
    decoded = null;
    const off = new Ctx(1, Math.ceil(monoIn.duration * SR), SR);
    const node = off.createBufferSource();
    node.buffer = monoIn;
    node.connect(off.destination);
    node.start();
    decoded = await off.startRendering();
  }

  const C = decoded.numberOfChannels;
  const n = decoded.length;
  const y = new Float64Array(n);
  for (let c = 0; c < C; c++) {
    const src = decoded.getChannelData(c);
    for (let i = 0; i < n; i++) y[i] += src[i];
  }
  decoded = null; // let the AudioBuffer go before analysis allocates
  let peak = 0;
  for (let i = 0; i < n; i++) {
    y[i] /= C;
    const a = Math.abs(y[i]);
    if (a > peak) peak = a;
  }
  if (peak > 1e-9) for (let i = 0; i < n; i++) y[i] /= peak;
  return y;
}
