import type { Complex, Segment } from '../complex';

export type LayerKey =
  | 'lineA'
  | 'lineB'
  | 'lineSum'
  | 'lineProd'
  | 'lineDiff'
  | 'lineQuot'
  | 'linePowAB'
  | 'linePowBA'
  | 'lineExp'
  | 'lineLog'
  | 'lineRecip'
  | 'lineRatio'
  | 'lineLogSum'
  | 'lineExpProd'
  | 'lineMarkoffC'
  | 'regSum'
  | 'regProd'
  | 'regDiff'
  | 'regQuot'
  | 'regPowAB'
  | 'regPowBA'
  | 'regExp'
  | 'regLog'
  | 'regRatio'
  | 'regLogSum'
  | 'regExpProd'
  | 'regMarkoffC';

export type VisibleMap = Record<LayerKey, boolean>;

export const DEFAULT_VISIBLE: VisibleMap = {
  lineA: true,
  lineB: true,
  lineSum: true,
  lineProd: true,
  lineDiff: false,
  lineQuot: false,
  linePowAB: false,
  linePowBA: false,
  lineExp: false,
  lineLog: false,
  lineRecip: false,
  lineRatio: false,
  lineLogSum: false,
  lineExpProd: false,
  lineMarkoffC: false,
  regSum: true,
  regProd: true,
  regDiff: false,
  regQuot: false,
  regPowAB: false,
  regPowBA: false,
  regExp: false,
  regLog: false,
  regRatio: false,
  regLogSum: false,
  regExpProd: false,
  regMarkoffC: false,
};

export const REGION_ALPHA = 0.16;
export const ADAPTIVE_REGION_N = 32;
export const ADAPTIVE_MAX_DEPTH = 5;
export const ADAPTIVE_MAX_EDGE_PX = 28;
export const ADAPTIVE_MAX_DEVIATION_PX = 1.5;
export const CURVE_TOLERANCE_PX = 1.25;
export const REGION_BATCH = 24;
export const REGION_MAGNITUDE_LIMIT = 1e6;

export interface LineSampleContext {
  A: Segment | null;
  B: Segment | null;
  tolerance: number;
}

export interface BoundaryEdge {
  rawAt: (t: number) => Complex;
  valueAt: (raw: Complex, t: number) => Complex | null;
  hasJump?: (raw0: Complex, raw1: Complex) => boolean;
}

export interface RegionContext extends LineSampleContext {
  toScreen(p: Complex): { x: number; y: number };
  addScreenPolygon(c: CanvasRenderingContext2D, pts: { x: number; y: number }[]): boolean;
  addScreenPath(c: CanvasRenderingContext2D, pts: { x: number; y: number }[]): boolean;
  sampleBoundaryPath(edges: BoundaryEdge[], tolerance: number): { x: number; y: number }[] | null;
  drawAdaptiveRegion(
    c: CanvasRenderingContext2D,
    N: number,
    evalFn: (a: Complex, b: Complex) => Complex | null,
    hasJump?: (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => boolean,
    domainA?: Segment,
    domainB?: Segment,
  ): void;
  drawAdaptivePairRegion(
    c: CanvasRenderingContext2D,
    N: number,
    evalFn: (a: Complex, b: Complex) => [Complex, Complex] | null,
    domainA?: Segment,
    domainB?: Segment,
  ): void;
}

interface SeriesBase {
  key: LayerKey;
  label: string;
  description: string;
  color: string;
  lightColor: string;
  swatch: string;
  requiresB: boolean;
  fitCore?: boolean;
}

export interface LineSeriesEntry extends SeriesBase {
  kind: 'line';
  cache: 'static' | 'adaptive';
  chipName: string;
  chipClass: string;
  regionKey?: LayerKey;
  sample: (ctx: LineSampleContext) => Complex[][];
  evaluate: (a: Complex, b: Complex | null) => Complex | null;
  evaluateAt?: (A: Segment, B: Segment | null, alpha: number) => Complex | null;
  evaluateAllAt?: (A: Segment, B: Segment | null, alpha: number) => Complex[];
  fitPoints?: (ctx: LineSampleContext) => Complex[];
}

export interface RegionSeriesEntry extends SeriesBase {
  kind: 'region';
  paint: (ctx: RegionContext, c: CanvasRenderingContext2D) => void;
  fitPoints: (ctx: LineSampleContext) => Complex[];
}

export type SeriesEntry = LineSeriesEntry | RegionSeriesEntry;

export interface SeriesGroup {
  label: string;
  description: string;
  line: LineSeriesEntry;
  region: RegionSeriesEntry;
}
