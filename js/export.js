// Browser export helpers: PNG encoding, ZIP bundle via window.JSZip, and file download (spec §12).
import { renderFrameRGBA } from './render-raster.js';
import { renderFrameSVG } from './render-svg.js';

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error(`Could not allocate ${width}x${height} 2D canvas`);
  }
  return { canvas, ctx };
}

function canvasToPNGBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error(`PNG export failed for ${canvas.width}x${canvas.height} canvas (browser limit exceeded?)`));
      }
    }, 'image/png');
  });
}

function toClampedRGBA(rgba) {
  return rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba);
}

export async function frameToPNGBlob(rgba, cell) {
  const { canvas, ctx } = createCanvas(cell, cell);
  ctx.putImageData(new ImageData(toClampedRGBA(rgba), cell, cell), 0, 0);
  return canvasToPNGBlob(canvas);
}

export async function sheetToPNGBlob(frames, geom) {
  if (frames.length !== geom.positions.length) {
    throw new RangeError(
      `Frame count (${frames.length}) does not match geometry positions (${geom.positions.length})`
    );
  }
  const { canvas, ctx } = createCanvas(geom.width, geom.height);
  ctx.clearRect(0, 0, geom.width, geom.height);
  for (let i = 0; i < frames.length; i++) {
    const [x, y] = geom.positions[i];
    ctx.putImageData(new ImageData(toClampedRGBA(frames[i]), geom.cell, geom.cell), x, y);
  }
  return canvasToPNGBlob(canvas);
}

function round3(v) {
  return Math.floor(v * 1000 + 0.5) / 1000;
}

export async function buildZip(plates, style, opts = {}) {
  const JSZipCtor = globalThis.JSZip;
  if (!JSZipCtor) {
    throw new Error('JSZip is not loaded');
  }

  const cell = opts.cell ?? 512;
  const svgRes = opts.svgRes ?? 256;
  const zip = new JSZipCtor();

  for (let i = 0; i < plates.length; i++) {
    const plate = plates[i];
    const stem = `frame_${String(plate.index).padStart(3, '0')}`;
    const rgba = renderFrameRGBA(plate, style, cell);
    const pngBlob = await frameToPNGBlob(rgba, cell);
    zip.file(`${stem}.png`, pngBlob);
    zip.file(`${stem}.svg`, renderFrameSVG(plate, style, cell, svgRes));
    if (opts.onProgress) {
      opts.onProgress(i + 1, plates.length);
    }
  }

  const framesDoc = {
    source: opts.source ?? 'audio',
    duration: round3(opts.duration ?? 0),
    mode: opts.mode ?? 'auto',
    settings: opts.settings ?? {
      color: style.color,
      grain: style.grain,
      thickness: style.thickness,
      glow: style.glow,
      cell,
      svgRes,
    },
    frames: plates.map((p) => ({
      index: p.index,
      t: round3(p.t),
      m: p.m,
      n: p.n,
      a: p.a,
      b: p.b,
    })),
  };
  zip.file('frames.json', JSON.stringify(framesDoc, null, 2) + '\n');

  return zip.generateAsync({ type: 'blob' });
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
