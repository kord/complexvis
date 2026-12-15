import { sub } from '../complex';
import type { LineSeriesEntry } from './types';

const differenceLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineDiff',
  label: 'Difference line A(α) − B(α)',
  description: 'Difference line A(α) − B(α): pointwise difference of corresponding points.',
  color: '#ff6b6b',
  lightColor: '#dc2626',
  swatch: 'diff',
  requiresB: true,
  fitCore: true,
  cache: 'static',
  chipName: 'A(α) − B(α)',
  chipClass: 'chip-diff',
  regionKey: 'regDiff',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [[sub(A.p0, B.p0), sub(A.p1, B.p1)]];
  },
  evaluate: (a, b) => (b ? sub(a, b) : null),
};

export default differenceLine;
