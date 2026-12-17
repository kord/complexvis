import { clog, crossesBranchCut, lerp } from '../complex';
import type { Complex } from '../complex';
import {
  ADAPTIVE_MAX_DEPTH,
  ADAPTIVE_MAX_DEVIATION_PX,
  ADAPTIVE_MAX_EDGE_PX,
  ADAPTIVE_REGION_N,
  REGION_BATCH,
  REGION_MAGNITUDE_LIMIT,
} from './types';
import type { LineSampleContext, RegionContext } from './types';

const LOG_ADAPTIVE_MAX_DEPTH = 16;
const LOG_CUT_MIN_DEPTH = 10;
const LOG_NULL_MAX_DEPTH = ADAPTIVE_MAX_DEPTH;
const LOG_CULL_MARGIN = 1;

interface UvPoint {
  u: number;
  v: number;
  onCut?: boolean;
}

export function paintPrincipalLogRegion(
  ctx: RegionContext,
  c: CanvasRenderingContext2D,
  combine: (a: Complex, b: Complex) => Complex,
) {
  const { A, B } = ctx;
  if (!A || !B) return;
  const maxDepth = LOG_ADAPTIVE_MAX_DEPTH;
  let pending = 0;
  c.beginPath();

  const midpoint = (p: Complex, q: Complex): Complex => ({
    re: (p.re + q.re) / 2,
    im: (p.im + q.im) / 2,
  });
  const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.hypot(p.x - q.x, p.y - q.y);
  const evalWorld = (a: Complex, b: Complex) => clog(combine(a, b));
  const screenFromZ = (z: Complex) => {
    const v = clog(z);
    if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return null;
    return ctx.toScreen(v);
  };
  const flushIfNeeded = () => {
    if (pending >= REGION_BATCH) {
      c.fill();
      c.beginPath();
      pending = 0;
    }
  };
  const addQuad = (
    s00: { x: number; y: number },
    s10: { x: number; y: number },
    s11: { x: number; y: number },
    s01: { x: number; y: number },
  ) => {
    if (ctx.addScreenPolygon(c, [s00, s10, s11, s01])) {
      pending++;
      flushIfNeeded();
    }
  };
  const cellHasJump = (z00: Complex, z10: Complex, z11: Complex, z01: Complex) =>
    crossesBranchCut(z00, z10) ||
    crossesBranchCut(z10, z11) ||
    crossesBranchCut(z11, z01) ||
    crossesBranchCut(z01, z00);

  const addMappedPolygon = (poly: UvPoint[], a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
    let imSign = 0;
    for (const p of poly) {
      if (p.onCut) continue;
      const a = lerp(a0, a1, p.u);
      const b = lerp(b0, b1, p.v);
      const z = combine(a, b);
      if (Math.abs(z.im) > 1e-12) {
        imSign = z.im > 0 ? 1 : -1;
        break;
      }
    }
    if (imSign === 0) return;
    const screens: { x: number; y: number }[] = [];
    for (const p of poly) {
      const a = lerp(a0, a1, p.u);
      const b = lerp(b0, b1, p.v);
      const v = evalWorld(a, b);
      if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return;
      const mapped = p.onCut ? { re: v.re, im: imSign > 0 ? Math.PI : -Math.PI } : v;
      screens.push(ctx.toScreen(mapped));
    }
    if (ctx.addScreenPolygon(c, screens)) {
      pending++;
      flushIfNeeded();
    }
  };

  const splitCutCell = (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
    const uvCorners: UvPoint[] = [
      { u: 0, v: 0 },
      { u: 1, v: 0 },
      { u: 1, v: 1 },
      { u: 0, v: 1 },
    ];
    const zCorners = [combine(a0, b0), combine(a1, b0), combine(a1, b1), combine(a0, b1)];
    const crossings: UvPoint[] = [];
    const addCrossing = (p: UvPoint) => {
      if (!crossings.some((q) => Math.hypot(q.u - p.u, q.v - p.v) < 1e-7)) crossings.push(p);
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const za = zCorners[i];
      const zb = zCorners[j];
      const dIm = za.im - zb.im;
      if (Math.abs(dIm) < 1e-12) {
        if (Math.abs(za.im) < 1e-12 && Math.max(za.re, zb.re) < 0) return;
        continue;
      }
      const t = za.im / dIm;
      if (t < -1e-9 || t > 1 + 1e-9) continue;
      const tc = Math.min(1, Math.max(0, t));
      const re = za.re + tc * (zb.re - za.re);
      if (re > 0) continue;
      const pa = uvCorners[i];
      const pb = uvCorners[j];
      addCrossing({ u: pa.u + tc * (pb.u - pa.u), v: pa.v + tc * (pb.v - pa.v) });
    }
    if (crossings.length !== 2) return;
    const [c1, c2] = crossings;
    const du = c2.u - c1.u;
    const dv = c2.v - c1.v;
    if (du * du + dv * dv < 1e-14) return;
    const lineVal = (p: UvPoint) => du * (p.v - c1.v) - dv * (p.u - c1.u);
    const clipHalf = (keepPositive: boolean) => {
      const out: UvPoint[] = [];
      for (let i = 0; i < uvCorners.length; i++) {
        const prev = uvCorners[(i + uvCorners.length - 1) % uvCorners.length];
        const cur = uvCorners[i];
        const vPrev = lineVal(prev);
        const vCur = lineVal(cur);
        const prevInside = keepPositive ? vPrev >= -1e-12 : vPrev <= 1e-12;
        const curInside = keepPositive ? vCur >= -1e-12 : vCur <= 1e-12;
        const intersect = (): UvPoint => {
          const t = vPrev / (vPrev - vCur);
          return {
            u: prev.u + t * (cur.u - prev.u),
            v: prev.v + t * (cur.v - prev.v),
            onCut: true,
          };
        };
        if (curInside) {
          if (!prevInside) out.push(intersect());
          out.push({ ...cur, onCut: Math.abs(vCur) <= 1e-9 });
        } else if (prevInside) {
          out.push(intersect());
        }
      }
      return out;
    };
    for (const keepPositive of [true, false]) {
      const poly = clipHalf(keepPositive);
      if (poly.length >= 3) addMappedPolygon(poly, a0, b0, a1, b1);
    }
  };

  const subdivide = (a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) => {
    const ma = midpoint(a0, a1);
    const mb = midpoint(b0, b1);
    const next = depth + 1;
    addCell(a0, b0, ma, mb, next);
    addCell(ma, b0, a1, mb, next);
    addCell(a0, mb, ma, b1, next);
    addCell(ma, mb, a1, b1, next);
  };

  function addCell(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
    const z00 = combine(a0, b0);
    const z10 = combine(a1, b0);
    const z11 = combine(a1, b1);
    const z01 = combine(a0, b1);
    const s00 = screenFromZ(z00);
    const s10 = screenFromZ(z10);
    const s11 = screenFromZ(z11);
    const s01 = screenFromZ(z01);
    // For the sum/product maps, Re(log|z|) is maximized at a cell corner, so
    // if every corner is already left of the layer the whole cell is off-screen.
    if (
      s00 &&
      s10 &&
      s11 &&
      s01 &&
      Math.max(s00.x, s10.x, s11.x, s01.x) < -LOG_CULL_MARGIN
    ) {
      return;
    }
    if (!s00 || !s10 || !s11 || !s01) {
      if (depth < LOG_NULL_MAX_DEPTH) subdivide(a0, b0, a1, b1, depth);
      return;
    }
    if (cellHasJump(z00, z10, z11, z01)) {
      if (depth < maxDepth) {
        const xNeedA =
          Math.abs(s00.x - s10.x) > ADAPTIVE_MAX_EDGE_PX ||
          Math.abs(s01.x - s11.x) > ADAPTIVE_MAX_EDGE_PX;
        const xNeedB =
          Math.abs(s00.x - s01.x) > ADAPTIVE_MAX_EDGE_PX ||
          Math.abs(s10.x - s11.x) > ADAPTIVE_MAX_EDGE_PX;
        const next = depth + 1;
        if (xNeedA || xNeedB) {
          const ma = midpoint(a0, a1);
          const mb = midpoint(b0, b1);
          if (xNeedA && xNeedB) {
            subdivide(a0, b0, a1, b1, depth);
          } else if (xNeedA) {
            addCell(a0, b0, ma, b1, next);
            addCell(ma, b0, a1, b1, next);
          } else {
            addCell(a0, b0, a1, mb, next);
            addCell(a0, mb, a1, b1, next);
          }
          return;
        }
        if (depth < LOG_CUT_MIN_DEPTH) {
          subdivide(a0, b0, a1, b1, depth);
          return;
        }
      }
      splitCutCell(a0, b0, a1, b1);
      return;
    }
    if (depth < maxDepth) {
      const ma = midpoint(a0, a1);
      const mb = midpoint(b0, b1);
      const m0 = screenFromZ(combine(ma, b0));
      const m1 = screenFromZ(combine(a1, mb));
      const m2 = screenFromZ(combine(ma, b1));
      const m3 = screenFromZ(combine(a0, mb));
      let needA = !m0 || !m2;
      let needB = !m1 || !m3;
      if (!needA && m0 && m2) {
        if (
          dist(s00, s10) > ADAPTIVE_MAX_EDGE_PX ||
          dist(s01, s11) > ADAPTIVE_MAX_EDGE_PX ||
          dist(m0, { x: (s00.x + s10.x) / 2, y: (s00.y + s10.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX ||
          dist(m2, { x: (s01.x + s11.x) / 2, y: (s01.y + s11.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX
        ) {
          needA = true;
        }
      }
      if (!needB && m1 && m3) {
        if (
          dist(s00, s01) > ADAPTIVE_MAX_EDGE_PX ||
          dist(s10, s11) > ADAPTIVE_MAX_EDGE_PX ||
          dist(m1, { x: (s10.x + s11.x) / 2, y: (s10.y + s11.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX ||
          dist(m3, { x: (s00.x + s01.x) / 2, y: (s00.y + s01.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX
        ) {
          needB = true;
        }
      }
      if (needA || needB) {
        const next = depth + 1;
        if (needA && needB) {
          subdivide(a0, b0, a1, b1, depth);
        } else if (needA) {
          addCell(a0, b0, ma, b1, next);
          addCell(ma, b0, a1, b1, next);
        } else {
          addCell(a0, b0, a1, mb, next);
          addCell(a0, mb, a1, b1, next);
        }
        return;
      }
    }
    addQuad(s00, s10, s11, s01);
  }

  for (let i = 0; i < ADAPTIVE_REGION_N; i++) {
    const a0 = lerp(A.p0, A.p1, i / ADAPTIVE_REGION_N);
    const a1 = lerp(A.p0, A.p1, (i + 1) / ADAPTIVE_REGION_N);
    for (let j = 0; j < ADAPTIVE_REGION_N; j++) {
      const b0 = lerp(B.p0, B.p1, j / ADAPTIVE_REGION_N);
      const b1 = lerp(B.p0, B.p1, (j + 1) / ADAPTIVE_REGION_N);
      addCell(a0, b0, a1, b1, 0);
    }
  }
  if (pending > 0) c.fill();
}

export function principalLogRegionFitPoints(
  ctx: LineSampleContext,
  combine: (a: Complex, b: Complex) => Complex,
): Complex[] {
  const { A, B } = ctx;
  if (!A || !B) return [];
  const pts: Complex[] = [];
  for (let i = 0; i <= 36; i++) {
    const a = lerp(A.p0, A.p1, i / 36);
    for (let j = 0; j <= 36; j++) {
      const b = lerp(B.p0, B.p1, j / 36);
      const v = clog(combine(a, b));
      if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) pts.push(v);
    }
  }
  return pts;
}
