export interface TopoContourPath {
  d: string;
  isIndex: boolean;
}

interface Pt {
  x: number;
  y: number;
}

const contourCache = new Map<string, TopoContourPath[]>();

function keyOfPt(p: Pt): number {
  return (Math.round(p.x * 20) << 16) | (Math.round(p.y * 20) & 0xffff);
}

function smoothChaikin(pts: Pt[], closed: boolean): Pt[] {
  const len = pts.length;
  if (len < 3) return pts;
  const limit = closed ? len : len - 1;
  const out = new Array<Pt>(closed ? limit * 2 : limit * 2 + 2);
  let k = 0;
  if (!closed) out[k++] = pts[0];
  for (let i = 0; i < limit; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % len];
    out[k++] = { x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y };
    out[k++] = { x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y };
  }
  if (!closed) out[k++] = pts[len - 1];
  return out;
}

function lerpScalar(a: number, b: number, va: number, vb: number, t: number): number {
  const denom = vb - va;
  const f = Math.abs(denom) < 1e-6 ? 0.5 : (t - va) / denom;
  return a + (b - a) * f;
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
  const cacheKey = `${width}:${height}:${levels}`;
  const cached = contourCache.get(cacheKey);
  if (cached) return cached;

  const cols = 88;
  const rows = 48;
  const stride = cols + 1;
  const dx = width / cols;
  const dy = height / rows;

  // Evaluate smooth multi-peak elevation field into a flat Float64Array
  const grid = new Float64Array((rows + 1) * stride);
  let minVal = Infinity;
  let maxVal = -Infinity;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    const rowOffset = r * stride;
    const dvA = ((v - 0.84) * (v - 0.84)) / 0.28;
    const dvB = ((v - 0.08) * (v - 0.08)) / 0.22;
    const dvC = ((v - 0.62) * (v - 0.62)) / 0.22;
    const vWarp1 = 2.3 * v;
    const vWarp2 = 2.8 * v;
    const vWarp3 = -3.4 * v + 0.6;

    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const duA = u - 0.96;
      const duB = u - 0.86;
      const duC = u - 0.62;
      const peakA = 1.05 * Math.exp(-(duA * duA / 0.14 + dvA));
      const peakB = 0.72 * Math.exp(-(duB * duB / 0.1 + dvB));
      const ridgeC = 0.42 * Math.exp(-(duC * duC / 0.09 + dvC));
      const warp =
        0.11 * Math.sin(4.4 * u + vWarp1) * Math.cos(vWarp2 - 1.1 * u) +
        0.055 * Math.cos(6.2 * u + vWarp3);
      const val = peakA + peakB + ridgeC + warp + 0.16 * u;
      grid[rowOffset + c] = val;
      if (val < minVal) minVal = val;
      if (val > maxVal) maxVal = val;
    }
  }

  const results: TopoContourPath[] = [];

  for (let li = 1; li <= levels; li++) {
    const t = minVal + (li / (levels + 1)) * (maxVal - minVal);
    const segments: [Pt, Pt][] = [];

    for (let r = 0; r < rows; r++) {
      const row0 = r * stride;
      const row1 = (r + 1) * stride;
      const y0 = r * dy;
      const y1 = (r + 1) * dy;

      for (let c = 0; c < cols; c++) {
        const v0 = grid[row0 + c];
        const v1 = grid[row0 + c + 1];
        const v2 = grid[row1 + c + 1];
        const v3 = grid[row1 + c];

        const idx =
          (v0 >= t ? 8 : 0) |
          (v1 >= t ? 4 : 0) |
          (v2 >= t ? 2 : 0) |
          (v3 >= t ? 1 : 0);

        if (idx === 0 || idx === 15) continue;

        const x0 = c * dx;
        const x1 = (c + 1) * dx;

        switch (idx) {
          case 1:
          case 14:
            segments.push([
              { x: x0, y: lerpScalar(y0, y1, v0, v3, t) },
              { x: lerpScalar(x0, x1, v3, v2, t), y: y1 },
            ]);
            break;
          case 2:
          case 13:
            segments.push([
              { x: lerpScalar(x0, x1, v3, v2, t), y: y1 },
              { x: x1, y: lerpScalar(y0, y1, v1, v2, t) },
            ]);
            break;
          case 3:
          case 12:
            segments.push([
              { x: x0, y: lerpScalar(y0, y1, v0, v3, t) },
              { x: x1, y: lerpScalar(y0, y1, v1, v2, t) },
            ]);
            break;
          case 4:
          case 11:
            segments.push([
              { x: lerpScalar(x0, x1, v0, v1, t), y: y0 },
              { x: x1, y: lerpScalar(y0, y1, v1, v2, t) },
            ]);
            break;
          case 5: {
            const topPt: Pt = { x: lerpScalar(x0, x1, v0, v1, t), y: y0 };
            const rightPt: Pt = { x: x1, y: lerpScalar(y0, y1, v1, v2, t) };
            const bottomPt: Pt = { x: lerpScalar(x0, x1, v3, v2, t), y: y1 };
            const leftPt: Pt = { x: x0, y: lerpScalar(y0, y1, v0, v3, t) };
            if ((v0 + v1 + v2 + v3) * 0.25 >= t) {
              segments.push([leftPt, topPt], [bottomPt, rightPt]);
            } else {
              segments.push([leftPt, bottomPt], [topPt, rightPt]);
            }
            break;
          }
          case 6:
          case 9:
            segments.push([
              { x: lerpScalar(x0, x1, v0, v1, t), y: y0 },
              { x: lerpScalar(x0, x1, v3, v2, t), y: y1 },
            ]);
            break;
          case 7:
          case 8:
            segments.push([
              { x: x0, y: lerpScalar(y0, y1, v0, v3, t) },
              { x: lerpScalar(x0, x1, v0, v1, t), y: y0 },
            ]);
            break;
          case 10: {
            const topPt: Pt = { x: lerpScalar(x0, x1, v0, v1, t), y: y0 };
            const rightPt: Pt = { x: x1, y: lerpScalar(y0, y1, v1, v2, t) };
            const bottomPt: Pt = { x: lerpScalar(x0, x1, v3, v2, t), y: y1 };
            const leftPt: Pt = { x: x0, y: lerpScalar(y0, y1, v0, v3, t) };
            if ((v0 + v1 + v2 + v3) * 0.25 >= t) {
              segments.push([leftPt, bottomPt], [topPt, rightPt]);
            } else {
              segments.push([leftPt, topPt], [bottomPt, rightPt]);
            }
            break;
          }
        }
      }
    }

    // Stitch segments into continuous polylines using integer spatial keys
    const adj = new Map<number, { segIdx: number; end: 0 | 1 }[]>();
    const addAdj = (k: number, segIdx: number, end: 0 | 1) => {
      const list = adj.get(k);
      if (list) list.push({ segIdx, end });
      else adj.set(k, [{ segIdx, end }]);
    };

    for (let i = 0; i < segments.length; i++) {
      const [a, b] = segments[i];
      addAdj(keyOfPt(a), i, 0);
      addAdj(keyOfPt(b), i, 1);
    }

    const used = new Uint8Array(segments.length);
    const isIndex = li % 4 === 0;

    for (let i = 0; i < segments.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const forward: Pt[] = [segments[i][0], segments[i][1]];

      // Extend forward
      while (true) {
        const tailKey = keyOfPt(forward[forward.length - 1]);
        const nextList = adj.get(tailKey);
        const match = nextList?.find((n) => !used[n.segIdx]);
        if (!match) break;
        used[match.segIdx] = 1;
        const [sa, sb] = segments[match.segIdx];
        forward.push(match.end === 0 ? sb : sa);
      }

      // Extend backward in O(k) without unshift
      const backward: Pt[] = [];
      let curHead = forward[0];
      while (true) {
        const headKey = keyOfPt(curHead);
        const prevList = adj.get(headKey);
        const match = prevList?.find((n) => !used[n.segIdx]);
        if (!match) break;
        used[match.segIdx] = 1;
        const [sa, sb] = segments[match.segIdx];
        curHead = match.end === 0 ? sb : sa;
        backward.push(curHead);
      }

      let chain: Pt[];
      if (backward.length > 0) {
        backward.reverse();
        chain = backward.concat(forward);
      } else {
        chain = forward;
      }

      if (chain.length < 4) continue;
      const closed = keyOfPt(chain[0]) === keyOfPt(chain[chain.length - 1]);
      const basePts = closed ? chain.slice(0, -1) : chain;
      const smooth = smoothChaikin(smoothChaikin(basePts, closed), closed);

      let d = `M ${smooth[0].x.toFixed(1)} ${smooth[0].y.toFixed(1)}`;
      for (let pIdx = 1; pIdx < smooth.length; pIdx++) {
        const p = smooth[pIdx];
        d += ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      }
      if (closed) d += ' Z';

      results.push({ d, isIndex });
    }
  }

  contourCache.set(cacheKey, results);
  return results;
}
