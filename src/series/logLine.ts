import { clog, mul, sampleLogCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const logLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineLog',
  label: 'Log line Log(A(α) · B(α))',
  description: 'Log line Log(A(α)·B(α)): principal complex logarithm; discontinuous across the negative real axis.',
  color: '#fde047',
  lightColor: '#a16207',
  swatch: 'log',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'Log(A(α) · B(α))',
  chipClass: 'chip-log',
  regionKey: 'regLog',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleLogCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? clog(mul(a, b)) : null),
};

export default logLine;
