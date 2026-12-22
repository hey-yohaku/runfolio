export interface TopoContourPath {
  d: string;
  isIndex: boolean;
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Generates mathematically authentic, continuous, non-intersecting topographic
 * contour paths from a smooth 2D elevation field using Marching Squares +
 * polyline stitching + Chaikin curve smoothing.
 */
export function generateTopoContours(
  width: number,
  height: number,
  levels = 13
): TopoContourPath[] {
  const cols = 88;
  const rows = 48;
  const dx = width / cols;
  const dy = height / rows;

  // Evaluate smooth multi-peak elevation field (summit & ridge sweeping right -> bottom-right)
  const grid: number[][] = [];
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let r = 0; r <= rows; r++) {
    const row: number[] = [];
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      // Primary summit tucked near lower-right, secondary ridge near upper-right, saddle between
      const peakA = 1.05 * Math.exp(-(((u - 0.96) ** 2) / 0.14 + ((v - 0.84) ** 2) / 0.28));
      const peakB = 0.72 * Math.exp(-(((u - 0.86) ** 2) / 0.1 + ((v - 0.08) ** 2) / 0.22));
      const ridgeC = 0.42 * Math.exp(-(((u - 0.62) ** 2) / 0.09 + ((v - 0.62) ** 2) / 0.22));
      const warp =
        0.11 * Math.sin(4.4 * u + 2.3 * v) * Math.cos(2.8 * v - 1.1 * u) +
        0.055 * Math.cos(6.2 * u - 3.4 * v + 0.6);
      const val = peakA + peakB + ridgeC + warp + 0.16 * u;
      row.push(val);
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
    grid.push(row);
  }

  const keyOf = (p: Pt) => `${Math.round(p.x * 20)},${Math.round(p.y * 20)}`;

  const smoothChaikin = (pts: Pt[], closed: boolean): Pt[] => {
    if (pts.length < 3) return pts;
    const out: Pt[] = [];
    if (!closed) out.push(pts[0]);
    const limit = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < limit; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      out.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      out.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    if (!closed) out.push(pts[pts.length - 1]);
    return out;
  };

  const results: TopoContourPath[] = [];

  for (let li = 1; li <= levels; li++) {
    const t = minVal + (li / (levels + 1)) * (maxVal - minVal);
    const segments: [Pt, Pt][] = [];

    const interp = (a: Pt, b: Pt, va: number, vb: number): Pt => {
      const denom = vb - va;
      const f = Math.abs(denom) < 1e-6 ? 0.5 : (t - va) / denom;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v0 = grid[r][c];
        const v1 = grid[r][c + 1];
        const v2 = grid[r + 1][c + 1];
        const v3 = grid[r + 1][c];

        const idx =
          (v0 >= t ? 8 : 0) |
          (v1 >= t ? 4 : 0) |
          (v2 >= t ? 2 : 0) |
          (v3 >= t ? 1 : 0);

        if (idx === 0 || idx === 15) continue;

        const p0: Pt = { x: c * dx, y: r * dy };
        const p1: Pt = { x: (c + 1) * dx, y: r * dy };
        const p2: Pt = { x: (c + 1) * dx, y: (r + 1) * dy };
        const p3: Pt = { x: c * dx, y: (r + 1) * dy };

        const top = () => interp(p0, p1, v0, v1);
        const right = () => interp(p1, p2, v1, v2);
        const bottom = () => interp(p3, p2, v3, v2);
        const left = () => interp(p0, p3, v0, v3);

        switch (idx) {
          case 1:
          case 14:
            segments.push([left(), bottom()]);
            break;
          case 2:
          case 13:
            segments.push([bottom(), right()]);
            break;
          case 3:
          case 12:
            segments.push([left(), right()]);
            break;
          case 4:
          case 11:
            segments.push([top(), right()]);
            break;
          case 5: {
            const center = (v0 + v1 + v2 + v3) * 0.25;
            if (center >= t) {
              segments.push([left(), top()], [bottom(), right()]);
            } else {
              segments.push([left(), bottom()], [top(), right()]);
            }
            break;
          }
          case 6:
          case 9:
            segments.push([top(), bottom()]);
            break;
          case 7:
          case 8:
            segments.push([left(), top()]);
            break;
          case 10: {
            const center = (v0 + v1 + v2 + v3) * 0.25;
            if (center >= t) {
              segments.push([left(), bottom()], [top(), right()]);
            } else {
              segments.push([left(), top()], [bottom(), right()]);
            }
            break;
          }
        }
      }
    }

    // Stitch segments into continuous polylines
    const adj = new Map<string, { pt: Pt; segIdx: number; end: 0 | 1 }[]>();
    const addAdj = (k: string, pt: Pt, segIdx: number, end: 0 | 1) => {
      const list = adj.get(k);
      if (list) list.push({ pt, segIdx, end });
      else adj.set(k, [{ pt, segIdx, end }]);
    };

    segments.forEach(([a, b], i) => {
      addAdj(keyOf(a), a, i, 0);
      addAdj(keyOf(b), b, i, 1);
    });

    const used = new Uint8Array(segments.length);
    const isIndex = li % 4 === 0;

    for (let i = 0; i < segments.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const chain: Pt[] = [segments[i][0], segments[i][1]];

      // Extend forward
      while (true) {
        const tailKey = keyOf(chain[chain.length - 1]);
        const nextList = adj.get(tailKey);
        const match = nextList?.find((n) => !used[n.segIdx]);
        if (!match) break;
        used[match.segIdx] = 1;
        const [sa, sb] = segments[match.segIdx];
        chain.push(match.end === 0 ? sb : sa);
      }

      // Extend backward
      while (true) {
        const headKey = keyOf(chain[0]);
        const prevList = adj.get(headKey);
        const match = prevList?.find((n) => !used[n.segIdx]);
        if (!match) break;
        used[match.segIdx] = 1;
        const [sa, sb] = segments[match.segIdx];
        chain.unshift(match.end === 0 ? sb : sa);
      }

      if (chain.length < 4) continue;
      const closed = keyOf(chain[0]) === keyOf(chain[chain.length - 1]);
      const basePts = closed ? chain.slice(0, -1) : chain;
      const smooth = smoothChaikin(smoothChaikin(basePts, closed), closed);

      const d =
        smooth
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ') + (closed ? ' Z' : '');

      results.push({ d, isIndex });
    }
  }

  return results;
}
