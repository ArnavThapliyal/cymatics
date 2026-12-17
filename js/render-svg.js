// Vector SVG frame and sheet renderer (spec §10, §11).
import { marchingSquares } from './contour.js';
import { fieldGrid } from './field.js';

function round2(v) {
  const sign = v < 0 ? -1 : 1;
  return (sign * Math.floor(Math.abs(v) * 100 + 0.5)) / 100;
}

function fmtNum(v) {
  const s = v.toFixed(4).replace(/\.?0+$/, '');
  return s === '' || s === '-0' ? '0' : s;
}

function buildFilterDef(grain, T, G, seed, cell, filterId) {
  const hasGrain = grain > 0;
  const hasGlow = G > 0;
  if (!hasGrain && !hasGlow) return '';

  const dispScale = fmtNum(round2(grain * T * 3));
  const stdDev = fmtNum(G / 2);
  const open = `<filter id="${filterId}" filterUnits="userSpaceOnUse" x="0" y="0" width="${cell}" height="${cell}">`;

  if (hasGrain && hasGlow) {
    return (
      `${open}` +
      `<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${seed}" result="noise"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="noise" scale="${dispScale}" xChannelSelector="R" yChannelSelector="G" result="grained"/>` +
      `<feGaussianBlur in="grained" stdDeviation="${stdDev}" result="blur"/>` +
      `<feMerge><feMergeNode in="blur"/><feMergeNode in="grained"/></feMerge>` +
      `</filter>`
    );
  }
  if (hasGrain) {
    return (
      `${open}` +
      `<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="${seed}" result="noise"/>` +
      `<feDisplacementMap in="SourceGraphic" in2="noise" scale="${dispScale}" xChannelSelector="R" yChannelSelector="G"/>` +
      `</filter>`
    );
  }
  return (
    `${open}` +
    `<feGaussianBlur in="SourceGraphic" stdDeviation="${stdDev}" result="blur"/>` +
    `<feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>` +
    `</filter>`
  );
}

function contourPath(contour, scale) {
  const pts = contour.points;
  const coords = [];
  for (let i = 0; i < pts.length; i++) {
    coords.push(`${(pts[i][0] * scale).toFixed(2)},${(pts[i][1] * scale).toFixed(2)}`);
  }
  const d = `M ${coords.join(' L ')}${contour.closed ? ' Z' : ''}`;
  return `<path d="${d}"/>`;
}

function frameSvgBodyWithId(plate, style, cell, svgRes, filterId) {
  const T = (style.thickness * cell) / 512;
  const G = (style.glow * cell) / 512;
  const hasGrain = style.grain > 0;
  const hasGlow = G > 0;

  let fid = filterId;
  if (fid == null) {
    if (hasGrain && hasGlow) fid = 'fx';
    else if (hasGrain) fid = 'grain';
    else if (hasGlow) fid = 'glow';
  }

  const defsXml = fid != null ? buildFilterDef(style.grain, T, G, plate.index, cell, fid) : '';

  const F = fieldGrid(plate.m, plate.n, plate.a, plate.b, svgRes);
  const contours = marchingSquares(F, svgRes, 0);
  const scale = cell / (svgRes - 1);
  let paths = '';
  for (let i = 0; i < contours.length; i++) {
    if (contours[i].points.length >= 2) {
      paths += contourPath(contours[i], scale);
    }
  }

  const filterAttr = defsXml ? ` filter="url(#${fid})"` : '';
  const groupXml =
    `<g fill="none" stroke="${style.color}" stroke-width="${fmtNum(T)}" ` +
    `stroke-linecap="round" stroke-linejoin="round"${filterAttr}>${paths}</g>`;
  return { defsXml, groupXml };
}

export function renderFrameSVG(plate, style, cell, svgRes = 256) {
  const { defsXml, groupXml } = frameSvgBodyWithId(plate, style, cell, svgRes, null);
  const defsBlock = defsXml ? `<defs>${defsXml}</defs>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${cell}" height="${cell}" ` +
    `viewBox="0 0 ${cell} ${cell}">${defsBlock}${groupXml}</svg>`
  );
}

export function renderSheetSVG(plates, style, geom, svgRes = 256) {
  if (plates.length !== geom.positions.length) {
    throw new RangeError(
      `Plate count (${plates.length}) does not match geometry positions (${geom.positions.length})`
    );
  }

  const G = (style.glow * geom.cell) / 512;
  const hasGrain = style.grain > 0;
  const hasGlow = G > 0;

  const defsList = [];
  const groups = [];
  let sharedGlowAdded = false;

  for (let i = 0; i < plates.length; i++) {
    const plate = plates[i];
    const [x, y] = geom.positions[i];
    let fid = null;
    if (hasGrain && hasGlow) fid = `fx-${plate.index}`;
    else if (hasGrain) fid = `grain-${plate.index}`;
    else if (hasGlow) fid = 'glow';

    const { defsXml, groupXml } = frameSvgBodyWithId(plate, style, geom.cell, svgRes, fid);
    if (defsXml) {
      if (hasGrain) {
        defsList.push(defsXml);
      } else if (!sharedGlowAdded) {
        defsList.push(defsXml);
        sharedGlowAdded = true;
      }
    }
    groups.push(`<g transform="translate(${x},${y})">${groupXml}</g>`);
  }

  const defsBlock = defsList.length > 0 ? `<defs>${defsList.join('')}</defs>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${geom.width}" height="${geom.height}" ` +
    `viewBox="0 0 ${geom.width} ${geom.height}">${defsBlock}${groups.join('')}</svg>`
  );
}
