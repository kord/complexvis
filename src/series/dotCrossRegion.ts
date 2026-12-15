import { conj, lerp, mul } from '../complex';
import type { Complex } from '../complex';
import { isSimpleQuad, productMapHasFold } from './helpers';
import { PRODUCT_REGION_N, REGION_BATCH } from './types';
import type { RegionSeriesEntry } from './types';

const dotCrossRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regDotCross',
  label: 'Product region A(α)·conj(B(β))',
  description:
    'Region A(α)·conj(B(β)): product of segment A with the reflected B segment; its real and imaginary parts encode dot and cross products.',
  color: '#f43f5e',
  lightColor: '#be123c',
  swatch: 'block dot-cross',
  requiresB: true,
  paint: (ctx, c) => {
    const { A, B } = ctx;
    if (!A || !B) return;
    const bRef = { p0: conj(B.p0), p1: conj(B.p1) };
    const corners = [mul(A.p0, bRef.p0), mul(A.p1, bRef.p0), mul(A.p1, bRef.p1), mul(A.p0, bRef.p1)];
    const screenCorners = corners.map((p) => ctx.toScreen(p));
    if (isSimpleQuad(screenCorners) && !productMapHasFold(A, bRef)) {
      c.beginPath();
      if (ctx.addScreenPolygon(c, screenCorners)) c.fill();
      return;
    }
    const N = PRODUCT_REGION_N;
    const as: Complex[] = new Array(N + 1);
    const bcs: Complex[] = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      as[i] = lerp(A.p0, A.p1, t);
      bcs[i] = conj(lerp(B.p0, B.p1, t));
    }
    let pending = 0;
    c.beginPath();
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const added = ctx.addScreenPolygon(c, [
          ctx.toScreen(mul(as[i], bcs[j])),
          ctx.toScreen(mul(as[i + 1], bcs[j])),
          ctx.toScreen(mul(as[i + 1], bcs[j + 1])),
          ctx.toScreen(mul(as[i], bcs[j + 1])),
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
    return [
      mul(A.p0, conj(B.p0)),
      mul(A.p1, conj(B.p0)),
      mul(A.p1, conj(B.p1)),
      mul(A.p0, conj(B.p1)),
    ];
  },
};

export default dotCrossRegion;
