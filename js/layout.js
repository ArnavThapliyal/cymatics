// Sheet layout geometry and browser canvas limit warnings (spec §11).

export function geometry(n, { layout = 'grid', cols = 6, cell = 512, gap = 32, padding = 64 } = {}) {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`n must be an integer >= 0, got ${n}`);
  }
  if (layout !== 'strip' && layout !== 'grid') {
    throw new RangeError(`Unknown layout: ${String(layout)}`);
  }
  if (layout === 'grid' && (!Number.isInteger(cols) || cols < 1)) {
    throw new RangeError(`cols must be an integer >= 1, got ${cols}`);
  }
  if (!Number.isInteger(cell) || cell < 1) {
    throw new RangeError(`cell must be an integer >= 1, got ${cell}`);
  }

  if (n === 0) {
    const w = 2 * padding;
    const h = 2 * padding;
    return { width: w, height: h, cols: 0, rows: 0, cell, positions: [] };
  }

  const c = layout === 'strip' ? n : Math.min(cols, n);
  const rows = layout === 'strip' ? 1 : Math.ceil(n / cols);
  const width = 2 * padding + c * cell + (c - 1) * gap;
  const height = 2 * padding + rows * cell + (rows - 1) * gap;

  const positions = new Array(n);
  for (let i = 0; i < n; i++) {
    const col = i % c;
    const row = Math.floor(i / c);
    positions[i] = [padding + col * (cell + gap), padding + row * (cell + gap)];
  }

  return { width, height, cols: c, rows, cell, positions };
}

export function canvasLimitWarning(geom) {
  const { width, height } = geom;
  const area = width * height;
  if (width > 16384 || height > 16384 || area > 268435456) {
    return (
      `PNG sheet (${width}x${height}, ${area.toLocaleString('en-US')} px) exceeds browser canvas limits ` +
      `(max 16,384 px side or 268,435,456 px area). Switch to Grid layout or reduce cell size (SVG export still works).`
    );
  }
  if (area > 16777216) {
    return (
      `PNG sheet (${width}x${height}, ${area.toLocaleString('en-US')} px) exceeds iOS Safari's ` +
      `16,777,216 px area limit. Reduce cell size or export SVG on mobile Safari.`
    );
  }
  return null;
}
