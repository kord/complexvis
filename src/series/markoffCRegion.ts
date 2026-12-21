import { lerp } from '../complex';
import type { Complex } from '../complex';
import { markoffRoots } from './markoff';
import { ADAPTIVE_REGION_N, REGION_MAGNITUDE_LIMIT } from './types';
import type { RegionSeriesEntry } from './types';

const markoffCRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regMarkoffC',
  label: 'Markoff c region from a² + b² + c² = 3abc',
  description:
    'Region swept by both complex roots c of a² + b² + c² = 3abc as a = A(α) and b = B(β) vary independently.',
  color: '#e2e8f0',
  lightColor: '#475569',
  swatch: 'block markoff-c',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    ctx.drawAdaptivePairRegion(c, ADAPTIVE_REGION_N, markoffRoots);
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = [];
    const N = 28;
    for (let i = 0; i <= N; i++) {
      const a = lerp(A.p0, A.p1, i / N);
      for (let j = 0; j <= N; j++) {
        const b = lerp(B.p0, B.p1, j / N);
        const roots = markoffRoots(a, b);
        if (!roots) continue;
        for (const root of roots) {
          if (Math.hypot(root.re, root.im) <= REGION_MAGNITUDE_LIMIT) pts.push(root);
        }
      }
    }
    return pts;
  },
};

export default markoffCRegion;
