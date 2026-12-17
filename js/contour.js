// Marching squares contour extraction at iso-level (spec §10.2).

// Edge ids: 0 = Top (TL->TR), 1 = Right (TR->BR), 2 = Bottom (BL->BR), 3 = Left (TL->BL).
// Segments are oriented with values > level on the right of from -> to.
const CASE_SEGMENTS = [
  [],                 // 0: none
  [[0, 3]],           // 1: TL
  [[1, 0]],           // 2: TR
  [[1, 3]],           // 3: TL, TR
  [[2, 1]],           // 4: BR
  null,               // 5: TL, BR (saddle)
  [[2, 0]],           // 6: TR, BR
  [[2, 3]],           // 7: TL, TR, BR
  [[3, 2]],           // 8: BL
  [[0, 2]],           // 9: TL, BL
  null,               // 10: TR, BL (saddle)
  [[1, 2]],           // 11: TL, TR, BL
  [[3, 1]],           // 12: BR, BL
  [[0, 1]],           // 13: TL, BR, BL
  [[3, 0]],           // 14: TR, BR, BL
  [],                 // 15: all
];

function interp(v0, v1, level) {
  if (v0 === v1) return 0.5;
  return (level - v0) / (v1 - v0);
}

function normZero(v) {
  return v === 0 ? 0 : v;
}

function pointKey(pt) {
  return `${pt[0]},${pt[1]}`;
}

export function marchingSquares(F, S, level = 0) {
  const segments = [];

  for (let j = 0; j < S - 1; j++) {
    const row0 = j * S;
    const row1 = (j + 1) * S;

    for (let i = 0; i < S - 1; i++) {
      const v00 = F[row0 + i];
      const v10 = F[row0 + i + 1];
      const v11 = F[row1 + i + 1];
      const v01 = F[row1 + i];

      const caseIdx =
        (v00 > level ? 1 : 0) |
        (v10 > level ? 2 : 0) |
        (v11 > level ? 4 : 0) |
        (v01 > level ? 8 : 0);

      if (caseIdx === 0 || caseIdx === 15) continue;

      let pairs;
      if (caseIdx === 5) {
        const center = 0.25 * (v00 + v10 + v11 + v01);
        pairs = center > level ? [[0, 1], [2, 3]] : [[0, 3], [2, 1]];
      } else if (caseIdx === 10) {
        const center = 0.25 * (v00 + v10 + v11 + v01);
        pairs = center > level ? [[3, 0], [1, 2]] : [[1, 0], [3, 2]];
      } else {
        pairs = CASE_SEGMENTS[caseIdx];
      }

      const edgePoint = (edge) => {
        switch (edge) {
          case 0:
            return [normZero(i + interp(v00, v10, level)), normZero(j)];
          case 1:
            return [normZero(i + 1), normZero(j + interp(v10, v11, level))];
          case 2:
            return [normZero(i + interp(v01, v11, level)), normZero(j + 1)];
          case 3:
            return [normZero(i), normZero(j + interp(v00, v01, level))];
        }
      };

      for (let p = 0; p < pairs.length; p++) {
        const fromPt = edgePoint(pairs[p][0]);
        const toPt = edgePoint(pairs[p][1]);
        if (fromPt[0] === toPt[0] && fromPt[1] === toPt[1]) continue;
        segments.push([fromPt, toPt]);
      }
    }
  }

  // Assemble oriented segments into polylines / closed loops.
  let nextId = 0;
  const contours = new Map();
  const starts = new Map();
  const ends = new Map();

  for (let s = 0; s < segments.length; s++) {
    const [fromPt, toPt] = segments[s];
    const fromKey = pointKey(fromPt);
    const toKey = pointKey(toPt);

    const tail = starts.get(toKey);
    if (tail) starts.delete(toKey);
    const head = ends.get(fromKey);
    if (head) ends.delete(fromKey);

    if (tail && head) {
      if (tail.id === head.id) {
        head.closed = true;
      } else if (tail.id > head.id) {
        head.points.push(...tail.points);
        contours.delete(tail.id);
        starts.set(pointKey(head.points[0]), head);
        ends.set(pointKey(head.points[head.points.length - 1]), head);
      } else {
        tail.points.unshift(...head.points);
        starts.delete(pointKey(head.points[0]));
        contours.delete(head.id);
        starts.set(pointKey(tail.points[0]), tail);
        ends.set(pointKey(tail.points[tail.points.length - 1]), tail);
      }
    } else if (!tail && !head) {
      const c = { id: nextId++, points: [fromPt, toPt], closed: false };
      contours.set(c.id, c);
      starts.set(fromKey, c);
      ends.set(toKey, c);
    } else if (!head) {
      tail.points.unshift(fromPt);
      starts.set(fromKey, tail);
    } else {
      head.points.push(toPt);
      ends.set(toKey, head);
    }
  }

  const out = [];
  for (const c of contours.values()) {
    out.push({ points: c.points, closed: c.closed });
  }
  return out;
}
