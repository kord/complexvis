import { add } from '../complex';
import type { RegionSeriesEntry } from './types';

const sumRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regSum',
  label: 'Sum region A(α) + B(β)',
  description: 'Sum region A(α) + B(β): exact parallelogram swept as α and β vary independently.',
  color: '#b08cff',
  lightColor: '#7c3aed',
  swatch: 'block sum',
  requiresB: true,
  fitCore: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    c.beginPath();
    ctx.addScreenPolygon(c, [
      ctx.toScreen(add(A.p0, B.p0)),
      ctx.toScreen(add(A.p1, B.p0)),
      ctx.toScreen(add(A.p1, B.p1)),
      ctx.toScreen(add(A.p0, B.p1)),
    ]);
    c.fill();
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [add(A.p0, B.p0), add(A.p1, B.p0), add(A.p1, B.p1), add(A.p0, B.p1)];
  },
};

export default sumRegion;
