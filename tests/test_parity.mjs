// Parity with the CLI: spec/golden/expected.json (spec §13). m, n exact; t, a, b within 0.011.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SR, peakNormalise, round3 } from '../js/dsp.js';
import { analyse } from '../js/slicing.js';

/** Parse a PCM 16-bit WAV -> mono (channel average), peak-normalised Float64Array (§1, no resampling).
 *  int16 / 32768 matches what soundfile/librosa produce on the CLI side. */
function readWav16(path) {
  const buf = readFileSync(path);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`${path}: not a RIFF/WAVE file`);
  }
  let pos = 12, fmt = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const size = dv.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === 'fmt ') {
      fmt = {
        format: dv.getUint16(body, true), channels: dv.getUint16(body + 2, true),
        rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.bits !== 16) throw new Error(`${path}: need PCM16`);
      const C = fmt.channels, n = Math.floor(size / (2 * C));
      const y = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let s = 0;
        for (let c = 0; c < C; c++) s += dv.getInt16(body + 2 * (i * C + c), true) / 32768;
        y[i] = s / C;
      }
      return { y: peakNormalise(y), rate: fmt.rate };
    }
    pos = body + size + (size & 1);
  }
  throw new Error(`${path}: no data chunk`);
}

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'spec', 'golden');
const expected = JSON.parse(readFileSync(join(GOLDEN, 'expected.json'), 'utf8'));
const TOL = 0.011;

function compare(got, want, label) {
  assert.equal(got.length, want.length,
    `${label}: plate count ${got.length} != ${want.length}\n got ${JSON.stringify(got)}`);
  want.forEach((w, i) => {
    const g = got[i];
    const where = `${label} plate ${i + 1}`;
    assert.equal(g.index, w.index, `${where} index`);
    assert.equal(g.m, w.m, `${where} m: got ${g.m}, want ${w.m}`);
    assert.equal(g.n, w.n, `${where} n: got ${g.n}, want ${w.n}`);
    assert.ok(Math.abs(round3(g.t) - w.t) <= TOL, `${where} t: got ${g.t}, want ${w.t}`);
    assert.ok(Math.abs(g.a - w.a) <= TOL, `${where} a: got ${g.a}, want ${w.a}`);
    assert.ok(Math.abs(g.b - w.b) <= TOL, `${where} b: got ${g.b}, want ${w.b}`);
  });
}

test('expected.json covers the 4 golden WAVs', () => {
  assert.deepEqual(Object.keys(expected).sort(),
    ['clicks.wav', 'sections.wav', 'sine_110.wav', 'sine_880.wav']);
});

for (const [name, want] of Object.entries(expected)) {
  const { y, rate } = readWav16(join(GOLDEN, name));

  test(`${name}: 22050 Hz, duration matches`, () => {
    assert.equal(rate, SR);
    assert.ok(Math.abs(round3(y.length / SR) - want.duration) < 1e-9);
  });

  test(`${name}: Mode B count 4 matches CLI`, () => {
    const { plates } = analyse(y, { mode: 'count', count: 4 });
    compare(plates, want.count4, `${name} count4`);
  });

  test(`${name}: Mode A defaults match CLI`, () => {
    const { plates } = analyse(y, { mode: 'auto' });
    compare(plates, want.auto, `${name} auto`);
  });
}
