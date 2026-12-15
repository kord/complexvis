import { cpow, samplePowerCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const powerBALine: LineSeriesEntry = {
  kind: 'line',
  key: 'linePowBA',
  label: 'Power line B(α)^A(α)',
  description: 'Power line B(α)^A(α) = exp(A(α)·Log B(α)) using the principal logarithm.',
  color: '#a3e635',
  lightColor: '#4d7c0f',
  swatch: 'pow-ba',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'B(α)^A(α)',
  chipClass: 'chip-pow-ba',
  regionKey: 'regPowBA',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return samplePowerCurve('ba', A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? cpow(b, a) : null),
};

export default powerBALine;
