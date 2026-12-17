import { mul } from '../complex';
import { isSimpleQuad, productMapHasFold } from './helpers';
import { ADAPTIVE_REGION_N } from './types';
import type { RegionSeriesEntry } from './types';

const productRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regProd',
  label: 'Product region A(α) · B(β)',
  description: 'Product region A(α)·B(β): all products of points from A and B as α and β vary independently.',
  color: '#ff5c8a',
  lightColor: '#db2777',
  swatch: 'block prod',
  requiresB: true,
  fitCore: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    const corners = [mul(A.p0, B.p0), mul(A.p1, B.p0), mul(A.p1, B.p1), mul(A.p0, B.p1)];
    const screenCorners = corners.map((p) => ctx.toScreen(p));
    if (isSimpleQuad(screenCorners) && !productMapHasFold(A, B)) {
      c.beginPath();
      if (ctx.addScreenPolygon(c, screenCorners)) c.fill();
      return;
    }
    ctx.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, mul);
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [mul(A.p0, B.p0), mul(A.p1, B.p0), mul(A.p1, B.p1), mul(A.p0, B.p1)];
  },
};

export default productRegion;
