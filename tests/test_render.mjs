import test from 'node:test';
import assert from 'node:assert/strict';

import { PRESETS, getStyle } from '../js/presets.js';
import { nodalDistance, fieldGrid } from '../js/field.js';
import { marchingSquares } from '../js/contour.js';
import { renderFrameRGBA } from '../js/render-raster.js';
import { renderFrameSVG, renderSheetSVG } from '../js/render-svg.js';
import { geometry, canvasLimitWarning } from '../js/layout.js';

const PLATE_ANTISYM = { index: 1, t: 0.0, m: 3, n: 5, a: 0.71, b: -0.71 };
const PLATE_SYM = { index: 2, t: 0.0, m: 3, n: 5, a: 0.71, b: 0.71 };

// Reference values computed with CLI: cymatics.field.nodal_distance(3, 5, 0.71, -0.71, 512)
const CLI_DIST_SAMPLES = [
  [0, 0, 3.67121852964e-13],
  [10, 20, 6.86242320684],
  [123, 234, 24.0499836571],
  [256, 100, 0.499993246386],
  [511, 400, 20.1099290642],
];

// Reference path count computed with CLI: render_frame_svg(Plate(1,0,3,5,0.71,-0.71), style, 512, svg_res=256)
const CLI_ANTISYM_SVG_PATHS = 8;

test('presets table and validated getStyle overrides', () => {
  assert.deepEqual(Object.keys(PRESETS), ['classic_sand', 'obsidian_ink', 'neon_resonance']);
  assert.deepEqual(getStyle('classic_sand'), {
    color: '#E8D9B0',
    grain: 0.70,
    thickness: 1.5,
    glow: 0,
  });

  const custom = getStyle('obsidian_ink', { color: '#00ff88', grain: 1, thickness: 0.25, glow: 40 });
  assert.deepEqual(custom, { color: '#00ff88', grain: 1, thickness: 0.25, glow: 40 });

  for (const [id, ov] of [
    ['unknown_preset', {}],
    ['classic_sand', { color: 'FF0000' }],
    ['classic_sand', { color: '#123' }],
    ['classic_sand', { grain: -0.01 }],
    ['classic_sand', { grain: 1.01 }],
    ['classic_sand', { grain: Number.NaN }],
    ['classic_sand', { thickness: 0.24 }],
    ['classic_sand', { thickness: 20.01 }],
    ['classic_sand', { glow: -0.1 }],
    ['classic_sand', { glow: 40.1 }],
  ]) {
    assert.throws(() => getStyle(id, ov), RangeError);
  }
});

test('layout geometry and canvasLimitWarning', () => {
  const g = geometry(10, { layout: 'grid', cols: 4, cell: 100, gap: 10, padding: 20 });
  assert.equal(g.width, 470);
  assert.equal(g.height, 360);
  assert.equal(g.cols, 4);
  assert.equal(g.rows, 3);
  assert.deepEqual(g.positions[5], [130, 130]);

  const gs = geometry(4, { layout: 'strip', cell: 64, gap: 8, padding: 16 });
  assert.equal(gs.width, 312);
  assert.equal(gs.height, 96);
  assert.deepEqual(gs.positions, [[16, 16], [88, 16], [160, 16], [232, 16]]);

  assert.equal(canvasLimitWarning(geometry(4, { cell: 256 })), null);
  assert.match(canvasLimitWarning(geometry(30, { layout: 'strip', cell: 512 })) ?? '', /16,384/);
  assert.match(canvasLimitWarning(geometry(60, { layout: 'grid', cols: 6, cell: 512 })) ?? '', /iOS Safari/);
});

test('nodalDistance matches CLI field.nodal_distance within 1e-6', () => {
  const d = nodalDistance(3, 5, 0.71, -0.71, 512);
  assert.ok(d instanceof Float32Array);
  assert.equal(d.length, 512 * 512);
  for (const [row, col, ref] of CLI_DIST_SAMPLES) {
    const got = d[row * 512 + col];
    const tol = 1e-6 * Math.max(1, Math.abs(ref));
    assert.ok(Math.abs(got - ref) <= tol, `at (${row},${col}): got ${got}, expected ${ref}, tol ${tol}`);
  }
});

test('fieldGrid orientation and marchingSquares closed contours', () => {
  const F = fieldGrid(1, 2, 1, 0, 11); // f(x, y) = cos(2*pi*x)*cos(pi*y)
  assert.ok(F instanceof Float64Array);
  assert.ok(Math.abs(F[0 * 11 + 5] - -1) < 1e-12); // y=0, x=0.5 -> -1
  assert.ok(Math.abs(F[5 * 11 + 0]) < 1e-12); // y=0.5, x=0 -> 0

  const closedField = fieldGrid(2, 4, 1, 1, 64);
  const contours = marchingSquares(closedField, 64, 0);
  assert.ok(contours.some((c) => c.closed && c.points.length >= 4));
});

test('renderFrameRGBA transparent corners, line pixels, colour, glow, determinism', () => {
  for (const presetId of ['classic_sand', 'obsidian_ink', 'neon_resonance']) {
    const style = getStyle(presetId);
    const cell = 128;
    const rgba = renderFrameRGBA(PLATE_SYM, style, cell);
    assert.ok(rgba instanceof Uint8ClampedArray);
    assert.equal(rgba.length, cell * cell * 4);

    for (const [x, y] of [[0, 0], [cell - 1, 0], [0, cell - 1], [cell - 1, cell - 1]]) {
      const a = rgba[(y * cell + x) * 4 + 3];
      assert.equal(a, 0, `${presetId} corner (${x},${y}) alpha=${a}`);
    }

    let nonZero = 0;
    for (let k = 0; k < cell * cell; k++) {
      if (rgba[k * 4 + 3] > 0) nonZero++;
    }
    assert.ok(nonZero > cell, `${presetId} expected line pixels > ${cell}, got ${nonZero}`);
  }

  // Deterministic grain RNG
  const sand = getStyle('classic_sand');
  const a = renderFrameRGBA(PLATE_SYM, sand, 128);
  const b = renderFrameRGBA(PLATE_SYM, sand, 128);
  assert.deepEqual(a, b);

  // Exact line RGB & full alpha at cell 512 for obsidian_ink
  const ink512 = renderFrameRGBA(PLATE_SYM, getStyle('obsidian_ink'), 512);
  let maxA = 0;
  for (let k = 0; k < 512 * 512; k++) {
    const alpha = ink512[k * 4 + 3];
    if (alpha > maxA) maxA = alpha;
    if (alpha > 0) {
      assert.equal(ink512[k * 4], 0x11);
      assert.equal(ink512[k * 4 + 1], 0x11);
      assert.equal(ink512[k * 4 + 2], 0x11);
    }
  }
  assert.equal(maxA, 255);
});

test('renderFrameSVG matches CLI path count and has valid SVG structure without rect/text', () => {
  for (const presetId of ['classic_sand', 'obsidian_ink', 'neon_resonance']) {
    const style = getStyle(presetId);
    const svg = renderFrameSVG(PLATE_ANTISYM, style, 512, 256);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="512" height="512" viewBox="0 0 512 512">/);
    assert.ok(!/<rect[\s>]/i.test(svg), 'SVG must not contain <rect>');
    assert.ok(!/<text[\s>]/i.test(svg), 'SVG must not contain <text>');

    const paths = svg.match(/<path d="M [^"]+"\/>/g) ?? [];
    assert.equal(paths.length, CLI_ANTISYM_SVG_PATHS);

    if (presetId === 'obsidian_ink') {
      assert.ok(!svg.includes('<filter'));
    } else {
      const expectedId = presetId === 'classic_sand' ? 'grain' : 'fx';
      assert.ok(svg.includes(`id="${expectedId}"`));
      assert.ok(svg.includes('filterUnits="userSpaceOnUse" x="0" y="0" width="512" height="512"'));
    }
  }
});

test('renderSheetSVG places translated frames with unique per-plate filter ids', () => {
  const plates = [PLATE_ANTISYM, PLATE_SYM];
  const g = geometry(2, { layout: 'grid', cols: 2, cell: 128, gap: 10, padding: 20 });
  const svg = renderSheetSVG(plates, getStyle('neon_resonance'), g, 64);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="306" height="168" viewBox="0 0 306 168">/);
  assert.ok(!/<rect[\s>]/i.test(svg));
  assert.ok(!/<text[\s>]/i.test(svg));
  assert.ok(svg.includes('<g transform="translate(20,20)">'));
  assert.ok(svg.includes('<g transform="translate(158,20)">'));
  assert.ok(svg.includes('id="fx-1"'));
  assert.ok(svg.includes('id="fx-2"'));
  assert.ok(svg.includes('filterUnits="userSpaceOnUse" x="0" y="0" width="128" height="128"'));
});
