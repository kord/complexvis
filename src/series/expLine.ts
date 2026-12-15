import { add, cexp, sampleExpCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const expLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineExp',
  label: 'Exponential line exp(A(α) + B(α))',
  description: 'Exponential line exp(A(α) + B(α)): exponential of the pointwise sum.',
  color: '#7dd3fc',
  lightColor: '#0284c7',
  swatch: 'exp',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'exp(A(α) + B(α))',
  chipClass: 'chip-exp',
  regionKey: 'regExp',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleExpCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? cexp(add(a, b)) : null),
};

export default expLine;
