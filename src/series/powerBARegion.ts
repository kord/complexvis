import { paintPowerRegion, powerRegionFitPoints } from './powerRegionShared';
import type { RegionSeriesEntry } from './types';

const powerBARegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regPowBA',
  label: 'Power region B(β)^A(α)',
  description: 'Power region B(β)^A(α): principal complex powers with base from B and exponent from A.',
  color: '#a3e635',
  lightColor: '#4d7c0f',
  swatch: 'block pow-ba',
  requiresB: true,
  paint: (ctx, c) => paintPowerRegion(ctx, c, 'ba'),
  fitPoints: (ctx) => powerRegionFitPoints(ctx, 'ba'),
};

export default powerBARegion;
