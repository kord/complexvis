import { lerp, mul } from '../complex';
import type { Complex } from '../complex';
import { isSimpleQuad, productMapHasFold } from './helpers';
import { PRODUCT_REGION_N, REGION_BATCH } from './types';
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
    const N = PRODUCT_REGION_N;
    const as: Complex[] = new Array(N + 1);
    const bs: Complex[] = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      as[i] = lerp(A.p0, A.p1, t);
      bs[i] = lerp(B.p0, B.p1, t);
    }
    let pending = 0;
    c.beginPath();
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const added = ctx.addScreenPolygon(c, [
          ctx.toScreen(mul(as[i], bs[j])),
          ctx.toScreen(mul(as[i + 1], bs[j])),
          ctx.toScreen(mul(as[i + 1], bs[j + 1])),
          ctx.toScreen(mul(as[i], bs[j + 1])),
        ]);
        if (added && ++pending >= REGION_BATCH) {
          c.fill();
          c.beginPath();
          pending = 0;
        }
      }
    }
    if (pending > 0) c.fill();
  },
  fitPoints: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [mul(A.p0, B.p0), mul(A.p1, B.p0), mul(A.p1, B.p1), mul(A.p0, B.p1)];
  },
};

export default productRegion;
