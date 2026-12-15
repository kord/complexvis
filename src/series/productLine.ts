import { mul, productAt } from '../complex';
import type { Complex } from '../complex';
import type { LineSeriesEntry } from './types';

const PRODUCT_LINE_SAMPLES = 240;

const productLine: LineSeriesEntry = {
  kind: 'line',
  key: 'lineProd',
  label: 'Product line A(α) · B(α)',
  description: 'Product line A(α)·B(α): complex multiplication, combining rotation and scaling.',
  color: '#ff5c8a',
  lightColor: '#db2777',
  swatch: 'prod',
  requiresB: true,
  fitCore: true,
  cache: 'static',
  chipName: 'A(α) · B(α)',
  chipClass: 'chip-prod',
  regionKey: 'regProd',
  sample: (ctx) => {
    const { A, B } = ctx;
    if (!A || !B) return [];
    const pts: Complex[] = new Array(PRODUCT_LINE_SAMPLES + 1);
    for (let i = 0; i <= PRODUCT_LINE_SAMPLES; i++) {
      pts[i] = productAt(A, B, i / PRODUCT_LINE_SAMPLES);
    }
    return [pts];
  },
  evaluate: (a, b) => (b ? mul(a, b) : null),
};

export default productLine;
