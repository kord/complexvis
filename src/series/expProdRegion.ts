import { cexp, lerp, mul } from '../complex';
import type { Complex } from '../complex';
import { isSimplePolygon, productMapHasFold } from './helpers';
import { ADAPTIVE_REGION_N, REGION_MAGNITUDE_LIMIT } from './types';
import type { RegionSeriesEntry } from './types';

const expProdRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regExpProd',
  label: 'Exponential region exp(A(α) · B(β))',
  description:
    'Exponential region exp(A(α)·B(β)): exponential of the independent product region, with curved analytic boundaries.',
  color: '#818cf8',
  lightColor: '#4338ca',
  swatch: 'block exp-prod',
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
    if (!productMapHasFold(A, B)) {
      let minIm = Infinity;
      let maxIm = -Infinity;
      const samples = 17;
      for (let i = 0; i < samples; i++) {
        const a = lerp(A.p0, A.p1, i / (samples - 1));
        for (let j = 0; j < samples; j++) {
          const b = lerp(B.p0, B.p1, j / (samples - 1));
          const v = mul(a, b);
          minIm = Math.min(minIm, v.im);
          maxIm = Math.max(maxIm, v.im);
        }
      }
      if (maxIm - minIm < 2 * Math.PI - 1e-9) {
        const path = ctx.sampleBoundaryPath(
          edges.map(([a0, b0, a1, b1]) => ({
            rawAt: (t: number) => mul(lerp(a0, a1, t), lerp(b0, b1, t)),
            valueAt: (raw: Complex) => cexp(raw),
          })),
          ctx.tolerance,
        );
        if (path && isSimplePolygon(path) && ctx.addScreenPath(c, path)) {
          c.fill();
          return;
        }
      }
    }
    ctx.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, (a, b) => cexp(mul(a, b)));
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = lerp(A.p0, A.p1, i / 36);
      for (let j = 0; j <= 36; j++) {
        const b = lerp(B.p0, B.p1, j / 36);
        const v = cexp(mul(a, b));
        if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) pts.push(v);
      }
    }
    return pts;
  },
};

export default expProdRegion;
