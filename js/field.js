// Chladni plate wave field and nodal distance (spec §7, §10.1).

export function nodalDistance(m, n, a, b, R) {
  if (!Number.isInteger(R) || R < 1) {
    throw new RangeError(`R must be an integer >= 1, got ${R}`);
  }
  const dist = new Float32Array(R * R);
  const denom = Math.abs(a) + Math.abs(b);
  if (denom === 0) {
    return dist;
  }

  const nPi = n * Math.PI;
  const mPi = m * Math.PI;
  const cn = new Float64Array(R);
  const cm = new Float64Array(R);
  const sn = new Float64Array(R);
  const sm = new Float64Array(R);

  for (let i = 0; i < R; i++) {
    const coord = (i + 0.5) / R;
    const nArg = nPi * coord;
    const mArg = mPi * coord;
    cn[i] = Math.cos(nArg);
    cm[i] = Math.cos(mArg);
    sn[i] = Math.sin(nArg);
    sm[i] = Math.sin(mArg);
  }

  for (let j = 0; j < R; j++) {
    const cmy = cm[j];
    const cny = cn[j];
    const smy = sm[j];
    const sny = sn[j];
    const rowOffset = j * R;

    for (let i = 0; i < R; i++) {
      const cnx = cn[i];
      const cmx = cm[i];
      const snx = sn[i];
      const smx = sm[i];

      const f = (a * cmy * cnx + b * cny * cmx) / denom;
      const fx = (-a * nPi * cmy * snx - b * mPi * cny * smx) / denom;
      const fy = (-a * mPi * smy * cnx - b * nPi * sny * cmx) / denom;
      const gradPx = Math.hypot(fx, fy) / R;
      dist[rowOffset + i] = Math.abs(f) / Math.max(gradPx, 1e-6);
    }
  }

  return dist;
}

export function fieldGrid(m, n, a, b, S) {
  if (!Number.isInteger(S) || S < 2) {
    throw new RangeError(`S must be an integer >= 2, got ${S}`);
  }
  const F = new Float64Array(S * S);
  const denom = Math.abs(a) + Math.abs(b);
  if (denom === 0) {
    return F;
  }

  const nPi = n * Math.PI;
  const mPi = m * Math.PI;
  const cn = new Float64Array(S);
  const cm = new Float64Array(S);
  const invSpan = 1 / (S - 1);

  for (let i = 0; i < S; i++) {
    const coord = i * invSpan;
    cn[i] = Math.cos(nPi * coord);
    cm[i] = Math.cos(mPi * coord);
  }

  for (let j = 0; j < S; j++) {
    const cmy = cm[j];
    const cny = cn[j];
    const rowOffset = j * S;
    for (let i = 0; i < S; i++) {
      F[rowOffset + i] = (a * cmy * cn[i] + b * cny * cm[i]) / denom;
    }
  }

  return F;
}
