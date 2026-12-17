import { add, cexp, lerp } from '../complex';
import type { Complex } from '../complex';
import { isSimplePolygon } from './helpers';
import { ADAPTIVE_REGION_N, REGION_MAGNITUDE_LIMIT } from './types';
import type { RegionSeriesEntry } from './types';

const expRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regExp',
  label: 'Exponential region exp(A(α) + B(β))',
  description: 'Exponential region exp(A(α) + B(β)): exponential of the sum region, bounded by logarithmic spirals.',
  color: '#7dd3fc',
  lightColor: '#0284c7',
  swatch: 'block exp',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    const edges: [Complex, Complex, Complex, Complex][] = [
      [A.p0, B.p0, A.p1, B.p0],
      [A.p1, B.p0, A.p1, B.p1],
      [A.p1, B.p1, A.p0, B.p1],
      [A.p0, B.p1, A.p0, B.p0],
    ];
    const corners = [add(A.p0, B.p0), add(A.p1, B.p0), add(A.p1, B.p1), add(A.p0, B.p1)];
    const minIm = Math.min(...corners.map((p) => p.im));
    const maxIm = Math.max(...corners.map((p) => p.im));
    if (maxIm - minIm < 2 * Math.PI - 1e-9) {
      const path = ctx.sampleBoundaryPath(
        edges.map(([a0, b0, a1, b1]) => ({
          rawAt: (t: number) => add(lerp(a0, a1, t), lerp(b0, b1, t)),
          valueAt: (raw: Complex) => cexp(raw),
        })),
        ctx.tolerance,
      );
      if (path && isSimplePolygon(path) && ctx.addScreenPath(c, path)) {
        c.fill();
        return;
      }
    }
    ctx.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, (a, b) => cexp(add(a, b)));
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = lerp(A.p0, A.p1, i / 36);
      for (let j = 0; j <= 36; j++) {
        const b = lerp(B.p0, B.p1, j / 36);
        const v = cexp(add(a, b));
        if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) pts.push(v);
      }
    }
    return pts;
  },
};

export default expRegion;
