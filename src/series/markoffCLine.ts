import {
  markoffPrincipalRoot,
  markoffTrackedRoot,
  markoffTrackedRoots,
  sampleMarkoffRoots,
} from './markoff';
import type { LineSeriesEntry } from './types';

const markoffCLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineMarkoffC',
  label: 'Markoff c curve from a² + b² + c² = 3abc',
  description:
    'Complex roots c of a² + b² + c² = 3abc with a = A(α), b = B(α). Both root branches and their current-α markers are tracked continuously across the discriminant branch cut; the readout shows the continuous continuation of the principal branch.',
  color: '#e2e8f0',
  lightColor: '#475569',
  swatch: 'markoff-c',
  requiresB: true,
  cache: 'adaptive',
  chipName: 'c (principal)',
  chipClass: 'chip-markoff-c',
  regionKey: 'regMarkoffC',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    return sampleMarkoffRoots(A, B, ctx.tolerance);
  },
  evaluate: (a, b) => (b ? markoffPrincipalRoot(a, b) : null),
  evaluateAt: (A, B, alpha) => (B ? markoffTrackedRoot(A, B, alpha) : null),
  evaluateAllAt: (A, B, alpha) => {
    if (!B) return [];
    const roots = markoffTrackedRoots(A, B, alpha);
    return roots ? [roots[0], roots[1]] : [];
  },
};

export default markoffCLine;
