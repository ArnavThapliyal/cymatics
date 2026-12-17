// App controller: file -> decode -> worker analysis -> preview -> exports.
import { decodeToMono22050 } from './audio.js';
import { SR, round3 } from './dsp.js';
import { buildZip, download, sheetToPNGBlob } from './export.js';
import { canvasLimitWarning, geometry } from './layout.js';
import { getStyle } from './presets.js';
import { renderFrameRGBA } from './render-raster.js';
import { renderSheetSVG } from './render-svg.js';
import * as ui from './ui.js';

const SVG_RES = 256;
const PREVIEW_MAX_H = 6000;
const MIN_PREVIEW_CELL = 24; // device px
const PREVIEW_VH = 0.8;      // must match .preview { max-height: 80vh } in style.css

/** iOS / iPadOS (iPadOS 13+ reports itself as a Mac with touch). */
function isIOS() {
  const nav = globalThis.navigator || {};
  return /iPad|iPhone|iPod/.test(nav.userAgent || '')
    || (nav.platform === 'MacIntel' && (nav.maxTouchPoints || 0) > 1);
}

function exceedsHardCanvasLimit(g) {
  return g.width > 16384 || g.height > 16384 || g.width * g.height > 268435456;
}

const state = {
  source: null,      // file name
  stem: 'cymatics',
  duration: 0,
  plates: [],
  analysisId: 0,
  renderToken: 0,
  busy: false,
  y: null,           // only used when module workers are unavailable
};

// ---------------------------------------------------------------------------------------------
// Analysis (module worker, main-thread fallback)
let worker = null;
try {
  worker = new Worker(new URL('./analysis-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = onWorkerMessage;
  worker.onerror = (e) => {
    e.preventDefault();
    worker = null; // later files are analysed on the main thread
    if (state.source) {
      state.source = null;
      fail('the analysis worker failed; please load the file again.');
    }
  };
} catch {
  worker = null;
}

function onWorkerMessage(e) {
  const msg = e.data;
  if (msg.type === 'progress' && msg.id === state.analysisId) {
    ui.setProgress(msg.done / msg.total);
    ui.setStatus(`Analysing… ${Math.round((100 * msg.done) / msg.total)}%`);
  } else if (msg.type === 'result' && msg.id === state.analysisId) {
    onPlates(msg.plates, msg.duration);
  } else if (msg.type === 'error' && (msg.id == null || msg.id === state.analysisId)) {
    fail(msg.message);
  }
}

function analysisOptions() {
  const s = ui.readSettings();
  return { mode: s.mode, count: s.count, sensitivity: s.sensitivity, dedup: s.dedup, minGap: 0.4, maxPlates: 60 };
}

async function runAnalysis() {
  if (!state.source) return;
  const id = ++state.analysisId;
  const opts = analysisOptions();
  ui.setStatus('Analysing…');
  ui.setProgress(0);
  if (worker) {
    worker.postMessage({ type: 'analyse', id, ...opts });
  } else {
    const { analyse } = await import('./slicing.js');
    await new Promise((r) => setTimeout(r, 0));
    try {
      const { plates, duration } = analyse(state.y, opts);
      if (id === state.analysisId) onPlates(plates, duration);
    } catch (err) {
      fail(err.message);
    }
  }
}

let analysisTimer = 0;
function scheduleAnalysis() {
  clearTimeout(analysisTimer);
  analysisTimer = setTimeout(runAnalysis, 200);
}

async function onFile(file) {
  if (state.busy) return;
  state.busy = true;
  state.plates = [];
  frameCache.clear();
  ui.setButtons({ png: false, svg: false, zip: false });
  ui.setWarning(null);
  ui.setFileName(file.name);
  ui.setStatus('Decoding audio…');
  ui.setProgress(null);
  try {
    const bytes = await file.arrayBuffer();
    const y = await decodeToMono22050(bytes);
    state.source = file.name;
    state.stem = file.name.replace(/\.[^.]+$/, '') || 'cymatics';
    state.duration = y.length / SR;
    ui.setFileName(`${file.name} · ${formatTime(state.duration)}`);
    if (worker) {
      worker.postMessage({ type: 'load', buffer: y.buffer }, [y.buffer]); // transfer: no copy kept here
      state.y = null;
    } else {
      state.y = y;
    }
    state.busy = false;
    runAnalysis();
  } catch (err) {
    state.busy = false;
    state.source = null;
    fail(err.message || String(err));
  }
}

function onPlates(plates, duration) {
  state.plates = plates;
  state.duration = duration;
  ui.setProgress(null);
  ui.setStatus(`${plates.length} plate${plates.length === 1 ? '' : 's'}`);
  renderPreview();
}

function fail(message) {
  ui.setProgress(null);
  ui.setStatus(`Error: ${message}`);
}

// ---------------------------------------------------------------------------------------------
// Style / geometry
function currentStyle() {
  const s = ui.readSettings();
  return getStyle(s.preset, { color: s.color, grain: s.grain, thickness: s.thickness });
}

function currentGeometry(n = state.plates.length) {
  const s = ui.readSettings();
  return geometry(n, { layout: s.layout, cols: s.cols, cell: s.cell, gap: s.gap, padding: s.padding });
}

// RGBA cache: key -> Uint8ClampedArray
const frameCache = new Map();
function frameRGBA(plate, style, cell) {
  const key = `${plate.index}|${plate.m}|${plate.n}|${plate.a}|${plate.b}|${style.color}|${style.grain}|${style.thickness}|${style.glow}|${cell}`;
  let rgba = frameCache.get(key);
  if (!rgba) {
    rgba = renderFrameRGBA(plate, style, cell);
    if (frameCache.size > 400) frameCache.clear();
    frameCache.set(key, rgba);
  }
  return rgba;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

// ---------------------------------------------------------------------------------------------
// Preview: the sheet scaled to fit, each plate rendered at the scaled cell size
async function renderPreview() {
  const token = ++state.renderToken;
  const canvas = ui.previewCanvas();
  const plates = state.plates;
  if (!plates.length) {
    canvas.width = canvas.height = 0;
    ui.setEmpty(true);
    ui.setButtons({ png: false, svg: false, zip: false });
    return;
  }
  let style, geom;
  try {
    style = currentStyle();
    geom = currentGeometry();
  } catch (err) {
    ui.setStatus(`Error: ${err.message}`);
    return;
  }
  updateWarning(geom);
  const pgeom = previewGeometry(geom);
  const k = pgeom.cell / geom.cell;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = pgeom.width;
  canvas.height = pgeom.height;
  const cssW = pgeom.width / dpr;
  canvas.style.width = `${Math.round(cssW)}px`;
  // wider than the stage (only when the minimum preview cell kicks in): scroll instead of squeezing
  canvas.style.maxWidth = cssW > ui.previewWidth() + 1 ? 'none' : '100%';
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ui.setEmpty(false);
  // thickness/glow are specified at 512 px and scale with the cell (§8), so a scaled-down cell
  // previews the export faithfully
  for (let i = 0; i < plates.length; i++) {
    if (token !== state.renderToken) return;
    const rgba = frameRGBA(plates[i], style, pgeom.cell);
    const [x, y] = pgeom.positions[i];
    ctx.putImageData(new ImageData(rgba, pgeom.cell, pgeom.cell), x, y);
    if (i % 4 === 3) await nextFrame();
  }
  if (token !== state.renderToken) return;
  refreshButtons();
  ui.setMeta(`Sheet ${geom.width} × ${geom.height} px · ${plates.length} plates · cell ${geom.cell} px`
    + (k < 1 ? ` · preview at ${Math.round(k * 100)}%` : ''));
}

/**
 * The export geometry scaled uniformly for the preview: cell, gap and padding all scale by the same
 * factor and the layout formula (§11) is re-applied, so plates never overlap or clip. The preview cell
 * never drops below MIN_PREVIEW_CELL; when that makes the sheet wider than the stage, it scrolls.
 */
function previewGeometry(geom) {
  const s = ui.readSettings();
  const dpr = window.devicePixelRatio || 1;
  const maxW = Math.max(200, ui.previewWidth()) * dpr;
  // the stage is capped at 80vh in CSS (.preview max-height); 26 px = its padding + border
  const maxH = Math.min(PREVIEW_MAX_H, Math.max(160, window.innerHeight * PREVIEW_VH - 26) * dpr);
  const fit = Math.min(1, maxW / geom.width, maxH / geom.height);
  const pcell = Math.max(Math.min(geom.cell, MIN_PREVIEW_CELL), Math.round(geom.cell * fit));
  const k = pcell / geom.cell;
  return geometry(state.plates.length, {
    layout: s.layout, cols: s.cols, cell: pcell,
    gap: Math.round(s.gap * k), padding: Math.round(s.padding * k),
  });
}

/** Enable downloads from the CURRENT plates and settings. */
function refreshButtons() {
  if (!state.plates.length) {
    ui.setButtons({ png: false, svg: false, zip: false });
    return;
  }
  let hardLimit = true;
  try {
    hardLimit = exceedsHardCanvasLimit(currentGeometry());
  } catch { /* invalid settings: keep PNG off */ }
  ui.setButtons({ png: !hardLimit, svg: true, zip: true });
}

function updateWarning(geom) {
  let msg = canvasLimitWarning(geom);
  // canvasLimitWarning also reports iOS Safari's 16,777,216 px area cap; that only applies on iOS/iPadOS.
  // Desktop browsers keep the §11 rules (16,384 px side, 268,435,456 px area).
  if (msg && !exceedsHardCanvasLimit(geom) && !isIOS()) msg = null;
  const s = ui.readSettings();
  ui.setWarning(msg, Boolean(msg) && s.layout === 'strip');
}

let viewTimer = 0;
function scheduleView() {
  clearTimeout(viewTimer);
  viewTimer = setTimeout(renderPreview, 60);
}

// ---------------------------------------------------------------------------------------------
// Exports
function settingsDoc(style) {
  const s = ui.readSettings();
  return {
    count: s.count, sensitivity: s.sensitivity, dedup: s.dedup, min_gap: 0.4, max_plates: 60,
    preset: s.preset, color: style.color, grain: style.grain, thickness: style.thickness, glow: style.glow,
    layout: s.layout, cols: s.cols, cell: s.cell, gap: s.gap, padding: s.padding, svg_res: SVG_RES,
  };
}

async function onDownload(kind) {
  if (!state.plates.length) return;
  const style = currentStyle();
  const geom = currentGeometry();
  const plates = state.plates;
  ui.setButtons({ png: false, svg: false, zip: false });
  try {
    if (kind === 'svg') {
      const svg = renderSheetSVG(plates, style, geom, SVG_RES);
      download(new Blob([svg], { type: 'image/svg+xml' }), `${state.stem}_sheet.svg`);
    } else if (kind === 'png') {
      ui.setStatus('Rendering sheet PNG…');
      const frames = [];
      for (let i = 0; i < plates.length; i++) {
        frames.push(frameRGBA(plates[i], style, geom.cell));
        ui.setProgress((i + 1) / plates.length);
        await nextFrame();
      }
      const blob = await sheetToPNGBlob(frames, geom);
      download(blob, `${state.stem}_sheet.png`);
    } else {
      ui.setStatus('Building ZIP…');
      const blob = await buildZip(plates, style, {
        cell: geom.cell, svgRes: SVG_RES, source: state.source, duration: state.duration,
        mode: ui.readSettings().mode, settings: settingsDoc(style),
        onProgress: (d, t) => ui.setProgress(d / t),
      });
      download(blob, `${state.stem}_frames.zip`);
    }
    ui.setStatus(`${plates.length} plate${plates.length === 1 ? '' : 's'}`);
  } catch (err) {
    fail(err.message || String(err));
  } finally {
    ui.setProgress(null);
    refreshButtons(); // settings may have changed while the export ran
  }
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = round3(sec - 60 * m);
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

ui.bind({
  onFile,
  onAnalysisChange: scheduleAnalysis,
  onViewChange: scheduleView,
  onDownload,
  onSwitchToGrid: () => { ui.setLayoutGrid(); renderPreview(); },
});
ui.applyPreset(ui.readSettings().preset);
window.addEventListener('resize', scheduleView);
