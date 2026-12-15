import { cpow, sampleRealPowerCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const realPowerLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineRealPow',
  label: 'Power family A(α)^c',
  description:
    'Real power family A(α)^c on the principal branch (integer or fractional exponent). Change c with the slider below the plot.',
  color: '#8b5cf6',
  lightColor: '#4f46e5',
  swatch: 'real-pow',
  requiresB: false,
  cache: 'adaptive',
  chipName: 'A(α)^c',
  chipClass: 'chip-real-pow',
  sample: (ctx) => {
    if (!ctx.A) return [];
    return sampleRealPowerCurve(ctx.A, ctx.powerC, ctx.tolerance);
  },
  evaluate: (a, _b, powerC) => cpow(a, { re: powerC, im: 0 }),
};

export default realPowerLine;
