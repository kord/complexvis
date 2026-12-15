import { clog, crossesBranchCut, lerp, mul } from '../complex';
import type { Complex } from '../complex';
import {
  ADAPTIVE_MAX_DEPTH,
  ADAPTIVE_MAX_DEVIATION_PX,
  ADAPTIVE_MAX_EDGE_PX,
  ADAPTIVE_REGION_N,
  REGION_BATCH,
  REGION_MAGNITUDE_LIMIT,
} from './types';
import type { RegionSeriesEntry } from './types';

interface UvPoint {
  u: number;
  v: number;
  onCut?: boolean;
}

const logRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regLog',
  label: 'Log region Log(A(α) · B(β))',
  description:
    'Log region Log(A(α)·B(β)): principal logarithm of the product region, split along the branch cut at Im = ±π.',
  color: '#fde047',
  lightColor: '#a16207',
  swatch: 'block log',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    const maxDepth = ADAPTIVE_MAX_DEPTH;
    let pending = 0;
    c.beginPath();

    const midpoint = (p: Complex, q: Complex): Complex => ({
      re: (p.re + q.re) / 2,
      im: (p.im + q.im) / 2,
    });
    const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
      Math.hypot(p.x - q.x, p.y - q.y);
    const evalWorld = (a: Complex, b: Complex) => clog(mul(a, b));
    const evalScreen = (a: Complex, b: Complex) => {
      const v = evalWorld(a, b);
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
    const hasJump = (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
      const z00 = mul(a0, b0);
      const z10 = mul(a1, b0);
      const z11 = mul(a1, b1);
      const z01 = mul(a0, b1);
      return (
        crossesBranchCut(z00, z10) ||
        crossesBranchCut(z10, z11) ||
        crossesBranchCut(z11, z01) ||
        crossesBranchCut(z01, z00)
      );
    };

    const addMappedPolygon = (poly: UvPoint[], a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
      let imSign = 0;
      for (const p of poly) {
        if (p.onCut) continue;
        const a = lerp(a0, a1, p.u);
        const b = lerp(b0, b1, p.v);
        const z = mul(a, b);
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
      const zCorners = [mul(a0, b0), mul(a1, b0), mul(a1, b1), mul(a0, b1)];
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
      if (hasJump(a0, b0, a1, b1)) {
        if (depth < maxDepth) subdivide(a0, b0, a1, b1, depth);
        else splitCutCell(a0, b0, a1, b1);
        return;
      }
      const s00 = evalScreen(a0, b0);
      const s10 = evalScreen(a1, b0);
      const s11 = evalScreen(a1, b1);
      const s01 = evalScreen(a0, b1);
      if (!s00 || !s10 || !s11 || !s01) {
        if (depth < maxDepth) subdivide(a0, b0, a1, b1, depth);
        return;
      }
      if (depth < maxDepth) {
        const ma = midpoint(a0, a1);
        const mb = midpoint(b0, b1);
        const m0 = evalScreen(ma, b0);
        const m1 = evalScreen(a1, mb);
        const m2 = evalScreen(ma, b1);
        const m3 = evalScreen(a0, mb);
        let needSubdivide = !m0 || !m1 || !m2 || !m3;
        const corners = [s00, s10, s11, s01];
        if (!needSubdivide) {
          for (let k = 0; k < 4; k++) {
            if (dist(corners[k], corners[(k + 1) % 4]) > ADAPTIVE_MAX_EDGE_PX) {
              needSubdivide = true;
              break;
            }
          }
        }
        if (!needSubdivide && m0 && m1 && m2 && m3) {
          const mids = [m0, m1, m2, m3];
          for (let k = 0; k < 4; k++) {
            const p = corners[k];
            const q = corners[(k + 1) % 4];
            const chordMid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
            if (dist(mids[k], chordMid) > ADAPTIVE_MAX_DEVIATION_PX) {
              needSubdivide = true;
              break;
            }
          }
        }
        if (needSubdivide) {
          subdivide(a0, b0, a1, b1, depth);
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
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = lerp(A.p0, A.p1, i / 36);
      for (let j = 0; j <= 36; j++) {
        const b = lerp(B.p0, B.p1, j / 36);
        const v = clog(mul(a, b));
        if (v) pts.push(v);
      }
    }
    return pts;
  },
};

export default logRegion;
