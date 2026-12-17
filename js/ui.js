// DOM layer: reads controls, reflects state. No analysis or rendering here.
import { PRESETS } from './presets.js';

const $ = (id) => document.getElementById(id);

const RANGES = {
  sensitivity: (v) => v.toFixed(2),
  dedup: (v) => v.toFixed(2),
  count: (v) => String(v),
  grain: (v) => v.toFixed(2),
  thickness: (v) => `${v.toFixed(2)} px`,
  cols: (v) => String(v),
  cell: (v) => `${v} px`,
  gap: (v) => `${v} px`,
  padding: (v) => `${v} px`,
};

const ANALYSIS_KEYS = new Set(['mode', 'sensitivity', 'dedup', 'count']);

function radio(name) {
  const el = document.querySelector(`input[name="${name}"]:checked`);
  return el ? el.value : null;
}

function syncOutputs() {
  for (const [id, fmt] of Object.entries(RANGES)) {
    $(`${id}-out`).textContent = fmt(Number($(id).value));
  }
  const mode = radio('mode');
  $('auto-opts').hidden = mode !== 'auto';
  $('count-opts').hidden = mode !== 'count';
  $('cols-field').hidden = radio('layout') !== 'grid';
}

/** Current settings from the controls. */
export function readSettings() {
  const num = (id) => Number($(id).value);
  return {
    mode: radio('mode'),
    sensitivity: num('sensitivity'),
    dedup: num('dedup'),
    count: num('count'),
    preset: radio('preset'),
    color: $('color').value.toUpperCase(),
    grain: num('grain'),
    thickness: num('thickness'),
    layout: radio('layout'),
    cols: num('cols'),
    cell: num('cell'),
    gap: num('gap'),
    padding: num('padding'),
  };
}

/** Reset the customizer (color, grain, thickness) to a preset's values. */
export function applyPreset(id) {
  const p = PRESETS[id];
  if (!p) return;
  $('color').value = p.color.toLowerCase();
  $('grain').value = String(p.grain);
  $('thickness').value = String(p.thickness);
  syncOutputs();
  autoPreviewBg();
}

/**
 * Wire controls.
 * @param {{onFile:(f:File)=>void, onAnalysisChange:()=>void, onViewChange:()=>void,
 *          onDownload:(kind:'png'|'svg'|'zip')=>void, onSwitchToGrid:()=>void}} h
 */
export function bind(h) {
  syncOutputs();

  $('file').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) h.onFile(f);
  });
  const drop = $('drop');
  for (const ev of ['dragenter', 'dragover']) {
    drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  }
  for (const ev of ['dragleave', 'drop']) {
    drop.addEventListener(ev, () => drop.classList.remove('over'));
  }
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation(); // the window-level drop handler below must not load it a second time
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) h.onFile(f);
  });
  // allow dropping anywhere on the page without the browser navigating to the file
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) h.onFile(f);
  });

  $('controls').addEventListener('input', (e) => {
    const t = e.target;
    syncOutputs();
    if (t.name === 'preset') applyPreset(t.value);
    const key = t.name || t.id;
    if (ANALYSIS_KEYS.has(key)) h.onAnalysisChange();
    else if (key !== 'file') h.onViewChange();
  });

  // Preview background: auto from the line colour whenever preset/colour changes; the toggle overrides
  // until the next preset/colour change.
  $('controls').addEventListener('input', (e) => {
    if (e.target.name === 'preset' || e.target.id === 'color') autoPreviewBg();
  });
  for (const el of document.querySelectorAll('input[name="previewbg"]')) {
    el.addEventListener('change', () => setPreviewBg(el.value));
  }
  autoPreviewBg();

  $('dl-png').addEventListener('click', () => h.onDownload('png'));
  $('dl-svg').addEventListener('click', () => h.onDownload('svg'));
  $('dl-zip').addEventListener('click', () => h.onDownload('zip'));
  $('to-grid').addEventListener('click', () => h.onSwitchToGrid());
}

/** WCAG relative luminance of '#RRGGBB'. */
export function relativeLuminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

// luminance of the two checkerboard base colours (#17191c dark, #ecebe7 light)
const L_DARK_BG = relativeLuminance('#17191c');
const L_LIGHT_BG = relativeLuminance('#ecebe7');

/** 'light' or 'dark': whichever checkerboard gives the line colour the higher contrast ratio. */
export function previewBgFor(hex) {
  const L = relativeLuminance(hex);
  const onDark = (L + 0.05) / (L_DARK_BG + 0.05);
  const onLight = (L_LIGHT_BG + 0.05) / (L + 0.05);
  return onLight > onDark ? 'light' : 'dark';
}

export function setPreviewBg(mode) {
  $(mode === 'light' ? 'bg-light' : 'bg-dark').checked = true;
  $('preview-wrap').classList.toggle('light', mode === 'light');
}

function autoPreviewBg() {
  setPreviewBg(previewBgFor($('color').value));
}

export function setLayoutGrid() {
  $('layout-grid').checked = true;
  syncOutputs();
}

export function setFileName(text) { $('file-name').textContent = text; }
export function setStatus(text) { $('status').textContent = text; }
export function setMeta(text) { $('meta').textContent = text; }

/** fraction in [0,1], or null to hide. */
export function setProgress(fraction) {
  const p = $('progress');
  if (fraction == null) { p.hidden = true; p.value = 0; return; }
  p.hidden = false;
  p.value = Math.max(0, Math.min(1, fraction));
}

/** text or null; `gridAction` shows the "Switch to grid" button. */
export function setWarning(text, gridAction = false) {
  $('warning').hidden = !text;
  $('warning-text').textContent = text || '';
  $('to-grid').hidden = !gridAction;
}

export function setButtons({ png, svg, zip }) {
  $('dl-png').disabled = !png;
  $('dl-svg').disabled = !svg;
  $('dl-zip').disabled = !zip;
}

export function setEmpty(isEmpty) { $('empty').hidden = !isEmpty; }

export function previewCanvas() { return $('preview'); }
export function previewWidth() { return $('preview-wrap').clientWidth - 24; }
