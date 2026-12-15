import { div, sampleReciprocalCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const ONE = { re: 1, im: 0 };

const reciprocalLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineRecip',
  label: 'Reciprocal 1 / A(α)',
  description:
    'Inversion / reciprocal 1 / A(α). Maps a line segment to a circular arc (or line); undefined where A = 0.',
  color: '#06b6d4',
  lightColor: '#0891b2',
  swatch: 'recip',
  requiresB: false,
  cache: 'adaptive',
  chipName: '1 / A(α)',
  chipClass: 'chip-recip',
  sample: (ctx) => {
    if (!ctx.A) return [];
    return sampleReciprocalCurve(ctx.A, ctx.tolerance);
  },
  evaluate: (a) => div(ONE, a),
};

export default reciprocalLine;
