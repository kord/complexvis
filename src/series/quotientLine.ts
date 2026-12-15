import { div, sampleQuotientCurve } from '../complex';
import type { LineSeriesEntry } from './types';

const quotientLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineQuot',
  label: 'Quotient line A(α) / B(α)',
  description: 'Quotient line A(α)/B(α): pointwise division; undefined where B(α) = 0.',
  color: '#e879f9',
  lightColor: '#c026d3',
  swatch: 'quot',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'A(α) / B(α)',
  chipClass: 'chip-quot',
  regionKey: 'regQuot',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleQuotientCurve(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? div(a, b) : null),
};

export default quotientLine;
