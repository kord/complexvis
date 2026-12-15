import { cexp, mul, sampleExpProductCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const expProdLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineExpProd',
  label: 'Exponential line exp(A(α) · B(α))',
  description: 'Exponential line exp(A(α)·B(α)): exponential of the pointwise product.',
  color: '#818cf8',
  lightColor: '#4338ca',
  swatch: 'exp-prod',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'exp(A(α) · B(α))',
  chipClass: 'chip-exp-prod',
  regionKey: 'regExpProd',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleExpProductCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? cexp(mul(a, b)) : null),
};

export default expProdLine;
