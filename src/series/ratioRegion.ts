import { add, crossRatio, crossesOriginSegment, lerp } from '../complex';
import type { Complex } from '../complex';
import { quadContainsOrigin } from './helpers';
import { ADAPTIVE_REGION_N, REGION_MAGNITUDE_LIMIT } from './types';
import type { RegionSeriesEntry } from './types';

const ratioRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regRatio',
  label: 'Ratio region (A(α) − B(β)) / (A(α) + B(β))',
  description:
    'Region (A(α) − B(β)) / (A(α) + B(β)): Möbius-normalized difference over independent α and β; singular where A + B = 0.',
  color: '#4ade80',
  lightColor: '#15803d',
  swatch: 'block ratio',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    ctx.drawAdaptiveRegion(
      c,
      ADAPTIVE_REGION_N,
      crossRatio,
      (a0, b0, a1, b1) => {
        const s00 = add(a0, b0);
        const s10 = add(a1, b0);
        const s11 = add(a1, b1);
        const s01 = add(a0, b1);
        return (
          crossesOriginSegment(s00, s10) ||
          crossesOriginSegment(s10, s11) ||
          crossesOriginSegment(s11, s01) ||
          crossesOriginSegment(s01, s00) ||
          quadContainsOrigin([s00, s10, s11, s01])
        );
      },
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
        const v = crossRatio(a, b);
        if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) pts.push(v);
      }
    }
    return pts;
  },
};

export default ratioRegion;
