import { add, clog, sampleLogSumCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const logSumLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineLogSum',
  label: 'Log line Log(A(α) + B(α))',
  description:
    'Log line Log(A(α) + B(α)): principal complex logarithm of the pointwise sum; discontinuous across the negative real axis and undefined where A(α) + B(α) = 0.',
  color: '#f97316',
  lightColor: '#c2410c',
  swatch: 'log-sum',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'Log(A(α) + B(α))',
  chipClass: 'chip-log-sum',
  regionKey: 'regLogSum',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleLogSumCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? clog(add(a, b)) : null),
};

export default logSumLine;
