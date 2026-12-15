import { add } from '../complex';
import { paintPrincipalLogRegion, principalLogRegionFitPoints } from './logRegionShared';
import type { RegionSeriesEntry } from './types';

const logSumRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regLogSum',
  label: 'Log region Log(A(α) + B(β))',
  description:
    'Log region Log(A(α) + B(β)): principal logarithm of the independent sum region, split along the branch cut at Im = ±π.',
  color: '#f97316',
  lightColor: '#c2410c',
  swatch: 'block log-sum',
  requiresB: true,
  paint: (ctx, c) => paintPrincipalLogRegion(ctx, c, add),
  fitPoints: (ctx) => principalLogRegionFitPoints(ctx, add),
};

export default logSumRegion;
