import differenceLine from './differenceLine';
import differenceRegion from './differenceRegion';
import dotCrossLine from './dotCrossLine';
import dotCrossRegion from './dotCrossRegion';
import expLine from './expLine';
import expProdLine from './expProdLine';
import expProdRegion from './expProdRegion';
import expRegion from './expRegion';
import logLine from './logLine';
import logRegion from './logRegion';
import logSumLine from './logSumLine';
import logSumRegion from './logSumRegion';
import powerABLine from './powerABLine';
import powerABRegion from './powerABRegion';
import powerBALine from './powerBALine';
import powerBARegion from './powerBARegion';
import productLine from './productLine';
import productRegion from './productRegion';
import quotientLine from './quotientLine';
import quotientRegion from './quotientRegion';
import ratioLine from './ratioLine';
import ratioRegion from './ratioRegion';
import reciprocalLine from './reciprocalLine';
import sumLine from './sumLine';
import sumRegion from './sumRegion';
import type { LineSeriesEntry, RegionSeriesEntry, SeriesGroup } from './types';

export * from './types';

export const SERIES_GROUPS: SeriesGroup[] = [
  {
    label: 'Sum',
    description: 'Pointwise sum A(α) + B(α) and the independent-parameter sum region A(α) + B(β).',
    line: sumLine,
    region: sumRegion,
  },
  {
    label: 'Product',
    description: 'Pointwise product A(α)·B(α) and the independent-parameter product region A(α)·B(β).',
    line: productLine,
    region: productRegion,
  },
  {
    label: 'Difference',
    description: 'Pointwise difference A(α) − B(α) and the independent-parameter difference region A(α) − B(β).',
    line: differenceLine,
    region: differenceRegion,
  },
  {
    label: 'Quotient',
    description: 'Pointwise quotient A(α)/B(α) and the independent-parameter quotient region A(α)/B(β).',
    line: quotientLine,
    region: quotientRegion,
  },
  {
    label: 'Power A^B',
    description: 'Principal complex power A(α)^B(α) and the independent-parameter power region A(α)^B(β).',
    line: powerABLine,
    region: powerABRegion,
  },
  {
    label: 'Power B^A',
    description: 'Principal complex power B(α)^A(α) and the independent-parameter power region B(β)^A(α).',
    line: powerBALine,
    region: powerBARegion,
  },
  {
    label: 'Exp',
    description: 'Exponential of the sum exp(A(α)+B(α)) and the region exp(A(α)+B(β)).',
    line: expLine,
    region: expRegion,
  },
  {
    label: 'Log',
    description: 'Principal logarithm Log(A(α)·B(α)) and the independent-parameter logarithm region Log(A(α)·B(β)).',
    line: logLine,
    region: logRegion,
  },
  {
    label: 'A·conj(B)',
    description:
      'A(α)·conj(B(α)): real part is the dot product A·B, imaginary part is the signed cross product; the region uses A(α)·conj(B(β)).',
    line: dotCrossLine,
    region: dotCrossRegion,
  },
  {
    label: 'Ratio',
    description:
      'Normalized difference (A − B)/(A + B) and the independent-parameter region (A(α) − B(β))/(A(α) + B(β)); singular where A + B = 0.',
    line: ratioLine,
    region: ratioRegion,
  },
  {
    label: 'Log sum',
    description:
      'Principal logarithm of the sum Log(A + B) and the region Log(A(α) + B(β)), split along the branch cut at Im = ±π.',
    line: logSumLine,
    region: logSumRegion,
  },
  {
    label: 'Exp product',
    description: 'Exponential of the product exp(A·B) and the independent-parameter region exp(A(α)·B(β)).',
    line: expProdLine,
    region: expProdRegion,
  },
];

export const EXTRA_LINES: LineSeriesEntry[] = [reciprocalLine];

export const LINE_SERIES: LineSeriesEntry[] = [...SERIES_GROUPS.map((group) => group.line), ...EXTRA_LINES];

export const REGION_SERIES: RegionSeriesEntry[] = SERIES_GROUPS.map((group) => group.region);
