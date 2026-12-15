import { crossesOriginSegment, div, lerp } from '../complex';
import type { Complex } from '../complex';
import { distanceFromOriginToSegment } from './helpers';
import { ADAPTIVE_REGION_N, REGION_MAGNITUDE_LIMIT } from './types';
import type { RegionSeriesEntry } from './types';

const quotientRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regQuot',
  label: 'Quotient region A(α) / B(β)',
  description: 'Quotient region A(α)/B(β): all quotients, bounded by lines and circular arcs; singular where B(β) = 0.',
  color: '#e879f9',
  lightColor: '#c026d3',
  swatch: 'block quot',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    if (distanceFromOriginToSegment(B) > 1e-9) {
      const path = ctx.sampleBoundaryPath(
        [
          {
            rawAt: (t) => lerp(A.p0, A.p1, t),
            valueAt: (a) => div(a, B.p0),
          },
          {
            rawAt: (t) => lerp(B.p0, B.p1, t),
            valueAt: (b) => div(A.p1, b),
            hasJump: crossesOriginSegment,
          },
          {
            rawAt: (t) => lerp(A.p1, A.p0, t),
            valueAt: (a) => div(a, B.p1),
          },
          {
            rawAt: (t) => lerp(B.p1, B.p0, t),
            valueAt: (b) => div(A.p0, b),
            hasJump: crossesOriginSegment,
          },
        ],
        ctx.tolerance,
      );
      if (path && ctx.addScreenPath(c, path)) {
        c.fill();
        return;
      }
    }
    ctx.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, div, (_a0, b0, _a1, b1) =>
      crossesOriginSegment(b0, b1),
    );
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = [];
    for (let i = 0; i <= 36; i++) {
      const a = lerp(A.p0, A.p1, i / 36);
      for (let j = 0; j <= 36; j++) {
        const b = lerp(B.p0, B.p1, j / 36);
        const v = div(a, b);
        if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) pts.push(v);
      }
    }
    return pts;
  },
};

export default quotientRegion;
