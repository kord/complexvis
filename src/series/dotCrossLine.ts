import { conj, mul, sampleDotCrossCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const dotCrossLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineDotCross',
  label: 'A(α)·conj(B(α))',
  description: 'A(α)·conj(B(α)): real part is the dot product A·B, imaginary part is the signed cross product.',
  color: '#f43f5e',
  lightColor: '#be123c',
  swatch: 'dot-cross',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'A(α)·conj(B(α))',
  chipClass: 'chip-dot-cross',
  regionKey: 'regDotCross',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleDotCrossCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? mul(a, conj(b)) : null),
};

export default dotCrossLine;
