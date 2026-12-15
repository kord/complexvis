import { add } from '../complex';
import type { LineSeriesEntry } from './types';

const sumLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineSum',
  label: 'Sum line A(α) + B(α)',
  description: 'Sum line A(α) + B(α): pointwise sum of corresponding points on the two segments.',
  color: '#b08cff',
  lightColor: '#7c3aed',
  swatch: 'sum',
  requiresB: true,
  fitCore: true,
  cache: 'static',
  chipName: 'A(α) + B(α)',
  chipClass: 'chip-sum',
  regionKey: 'regSum',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return [[add(A.p0, B.p0), add(A.p1, B.p1)]];
  },
  evaluate: (a, b) => (b ? add(a, b) : null),
};

export default sumLine;
