import { crossRatio, sampleCrossRatioCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const ratioLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineRatio',
  label: 'Ratio line (A(α) − B(α)) / (A(α) + B(α))',
  description:
    'Normalized difference (A(α) − B(α)) / (A(α) + B(α)): a Möbius cross-ratio map; undefined where A(α) + B(α) = 0.',
  color: '#4ade80',
  lightColor: '#15803d',
  swatch: 'ratio',
  requiresB: true,
  cache: 'adaptive',
  chipName: '(A(α) − B(α)) / (A(α) + B(α))',
  chipClass: 'chip-ratio',
  regionKey: 'regRatio',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleCrossRatioCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? crossRatio(a, b) : null),
};

export default ratioLine;
