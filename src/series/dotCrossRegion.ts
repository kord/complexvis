import { conj, mul } from '../complex';
import { isSimpleQuad, productMapHasFold } from './helpers';
import { ADAPTIVE_REGION_N } from './types';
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
    ctx.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, (a, b) => mul(a, conj(b)));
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
