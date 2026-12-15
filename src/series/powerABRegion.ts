import { paintPowerRegion, powerRegionFitPoints } from './powerRegionShared';
import type { RegionSeriesEntry } from './types';

const powerABRegion: RegionSeriesEntry = {
  kind: 'region',
  key: 'regPowAB',
  label: 'Power region A(α)^B(β)',
  description: 'Power region A(α)^B(β): principal complex powers over all independent α and β.',
  color: '#2dd4bf',
  lightColor: '#0d9488',
  swatch: 'block pow-ab',
  requiresB: true,
  paint: (ctx, c) => paintPowerRegion(ctx, c, 'ab'),
  fitPoints: (ctx) => powerRegionFitPoints(ctx, 'ab'),
};

export default powerABRegion;
