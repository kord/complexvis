import { mul } from '../complex';
import { paintPrincipalLogRegion, principalLogRegionFitPoints } from './logRegionShared';
import type { RegionSeriesEntry } from './types';

const logRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regLog',
  label: 'Log region Log(A(α) · B(β))',
  description:
    'Log region Log(A(α)·B(β)): principal logarithm of the product region, split along the branch cut at Im = ±π.',
  color: '#fde047',
  lightColor: '#a16207',
  swatch: 'block log',
  requiresB: true,
  paint: (ctx, c) => paintPrincipalLogRegion(ctx, c, mul),
  fitPoints: (ctx) => principalLogRegionFitPoints(ctx, mul),
};

export default logRegion;
