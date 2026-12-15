import { cpow, samplePowerCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const powerABLine: LineSeriesEntry = {
  kind: 'line',
  key: 'linePowAB',
  label: 'Power line A(α)^B(α)',
  description: 'Power line A(α)^B(α) = exp(B(α)·Log A(α)) using the principal logarithm.',
  color: '#2dd4bf',
  lightColor: '#0d9488',
  swatch: 'pow-ab',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'A(α)^B(α)',
  chipClass: 'chip-pow-ab',
  regionKey: 'regPowAB',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return samplePowerCurve('ab', A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? cpow(a, b) : null),
};

export default powerABLine;
