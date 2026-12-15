import { sub } from '../complex';
import type { RegionSeriesEntry } from './types';

const differenceRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regDiff',
  label: 'Difference region A(α) − B(β)',
  description: 'Difference region A(α) − B(β): exact parallelogram swept as α and β vary independently.',
  color: '#ff6b6b',
  lightColor: '#dc2626',
  swatch: 'block diff',
  requiresB: true,
  fitCore: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    c.beginPath();
    ctx.addScreenPolygon(c, [
      ctx.toScreen(sub(A.p0, B.p0)),
      ctx.toScreen(sub(A.p1, B.p0)),
      ctx.toScreen(sub(A.p1, B.p1)),
      ctx.toScreen(sub(A.p0, B.p1)),
    ]);
    c.fill();
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [sub(A.p0, B.p0), sub(A.p1, B.p0), sub(A.p1, B.p1), sub(A.p0, B.p1)];
  },
};

export default differenceRegion;
