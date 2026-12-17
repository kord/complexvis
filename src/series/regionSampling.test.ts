import { describe, it } from 'vitest';
import { add, cexp, clog, conj, crossRatio, cpow, div, lerp, mul, sub } from '../complex';
import type { Complex, Segment } from '../complex';
import { sampleAdaptiveCurve } from '../complex';
import { REGION_SERIES } from './index';
import { paintAdaptiveRegionGrid } from './adaptiveRegion';
import { ADAPTIVE_MAX_EDGE_PX, REGION_MAGNITUDE_LIMIT } from './types';
import type { BoundaryEdge, RegionContext, RegionSeriesEntry } from './types';

interface ScreenPoint {
  x: number;
  y: number;
}

interface View {
  width: number;
  height: number;
  cx: number;
  cy: number;
  scale: number;
}

interface Config {
  name: string;
  A: Segment;
  B: Segment;
}

const CONFIGS: Config[] = [
  {
    name: 'general',
    A: { p0: { re: -3, im: 0.5 }, p1: { re: 0.5, im: 2 } },
    B: { p0: { re: 1.5, im: -2 }, p1: { re: -0.5, im: 1.5 } },
  },
  {
    name: 'near-origin',
    A: {
      p0: { re: 0.11372276238691505, im: 0.4003398400671603 },
      p1: { re: -0.5750120166723713, im: -2.0365754201145707 },
    },
    B: {
      p0: { re: -0.12251174737396903, im: 0.5070995406176461 },
      p1: { re: -1.0735939437944326, im: -2.0098559542478833 },
    },
  },
  {
    name: 'quotient-pole',
    A: { p0: { re: 1, im: 0.5 }, p1: { re: 3, im: 2 } },
    B: { p0: { re: -1, im: 1 }, p1: { re: 1, im: -1 } },
  },
  {
    name: 'ratio-pole',
    A: { p0: { re: -2, im: 0.5 }, p1: { re: 0, im: 1.5 } },
    B: { p0: { re: 0, im: -0.5 }, p1: { re: 2, im: -1.5 } },
  },
  {
    name: 'exp-wrap',
    A: { p0: { re: 0.2, im: 0 }, p1: { re: 0.5, im: 8 } },
    B: { p0: { re: 0.2, im: 0 }, p1: { re: 0.5, im: -8 } },
  },
];

const EVAL: Record<string, (a: Complex, b: Complex) => Complex | null> = {
  regSum: add,
  regProd: mul,
  regDiff: sub,
  regQuot: div,
  regPowAB: (a, b) => cpow(a, b),
  regPowBA: (a, b) => cpow(b, a),
  regExp: (a, b) => cexp(add(a, b)),
  regLog: (a, b) => clog(mul(a, b)),
  regDotCross: (a, b) => mul(a, conj(b)),
  regRatio: crossRatio,
  regLogSum: (a, b) => clog(add(a, b)),
  regExpProd: (a, b) => cexp(mul(a, b)),
};

const COVER_TOLERANCE_PX = 1;
const MAX_GRID_EDGE_PX = ADAPTIVE_MAX_EDGE_PX + 4;

function makeView(scale = 80): View {
  return { width: 900, height: 600, cx: 0, cy: 0, scale };
}

function insidePolygon(pt: ScreenPoint, poly: ScreenPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function distanceToPolygon(pt: ScreenPoint, poly: ScreenPoint[]): number {
  let nearest = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    nearest = Math.min(nearest, Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)));
  }
  return nearest;
}

function sampleBoundaryPath(
  ctx: RegionContext,
  edges: BoundaryEdge[],
  tolerance: number,
): ScreenPoint[] | null {
  const pts: ScreenPoint[] = [];
  for (const edge of edges) {
    const curves = sampleAdaptiveCurve(
      edge.rawAt,
      edge.valueAt,
      edge.hasJump ?? (() => false),
      tolerance,
    );
    if (curves.length !== 1 || curves[0].length < 2) return null;
    for (const p of curves[0]) {
      const s = ctx.toScreen(p);
      if (
        !Number.isFinite(s.x) ||
        !Number.isFinite(s.y) ||
        Math.abs(s.x) > 1e6 ||
        Math.abs(s.y) > 1e6
      ) {
        return null;
      }
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last.x - s.x, last.y - s.y) > 1e-4) pts.push(s);
    }
  }
  if (pts.length > 1) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) pts.pop();
  }
  return pts.length >= 3 ? pts : null;
}

function paintAndCollect(series: RegionSeriesEntry, config: Config, view: View) {
  const polygons: ScreenPoint[][] = [];
  const adaptivePolygons: ScreenPoint[][] = [];
  const canvas = {
    beginPath() {},
    fill() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
  } as unknown as CanvasRenderingContext2D;
  const ctx: RegionContext = {
    A: config.A,
    B: config.B,
    tolerance: 1.25 / view.scale,
    toScreen: (p: Complex) => ({
      x: view.width / 2 + (p.re - view.cx) * view.scale,
      y: view.height / 2 - (p.im - view.cy) * view.scale,
    }),
    addScreenPolygon: (_c, pts) => {
      polygons.push(pts.map((p) => ({ ...p })));
      return true;
    },
    addScreenPath: (_c, pts) => {
      polygons.push(pts.map((p) => ({ ...p })));
      return true;
    },
    sampleBoundaryPath: (edges, tolerance) => sampleBoundaryPath(ctx, edges, tolerance),
    drawAdaptiveRegion: (_c, N, evalFn, hasJump, domainA, domainB) => {
      const segA = domainA ?? ctx.A;
      const segB = domainB ?? ctx.B;
      if (!segA || !segB) return;
      paintAdaptiveRegionGrid({
        N,
        segA,
        segB,
        evalFn,
        toScreen: ctx.toScreen,
        hasJump,
        width: view.width,
        height: view.height,
        addQuad: (s00, s10, s11, s01) => {
          const quad = [s00, s10, s11, s01];
          polygons.push(quad);
          adaptivePolygons.push(quad);
        },
      });
    },
  };
  series.paint(ctx, canvas);
  return { polygons, adaptivePolygons };
}

function collectBuckets(polygons: ScreenPoint[][], view: View) {
  const cells = 8;
  const buckets: ScreenPoint[][][] = Array.from({ length: cells * cells }, () => []);
  for (const poly of polygons) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of poly) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    if (maxX < 0 || minX > view.width || maxY < 0 || minY > view.height) continue;
    const x0 = Math.max(0, Math.min(cells - 1, Math.floor((Math.max(0, minX) / view.width) * cells)));
    const x1 = Math.max(0, Math.min(cells - 1, Math.floor((Math.min(view.width, maxX) / view.width) * cells)));
    const y0 = Math.max(0, Math.min(cells - 1, Math.floor((Math.max(0, minY) / view.height) * cells)));
    const y1 = Math.max(0, Math.min(cells - 1, Math.floor((Math.min(view.height, maxY) / view.height) * cells)));
    for (let bx = x0; bx <= x1; bx++) {
      for (let by = y0; by <= y1; by++) {
        buckets[by * cells + bx].push(poly);
      }
    }
  }
  return { buckets, cells };
}

function countUncovered(
  config: Config,
  evalFn: (a: Complex, b: Complex) => Complex | null,
  polygons: ScreenPoint[][],
  view: View,
) {
  const { buckets, cells } = collectBuckets(polygons, view);
  let total = 0;
  let uncovered = 0;
  const N = 25;
  for (let i = 1; i < N; i++) {
    for (let j = 1; j < N; j++) {
      const a = lerp(config.A.p0, config.A.p1, i / N);
      const b = lerp(config.B.p0, config.B.p1, j / N);
      const v = evalFn(a, b);
      if (!v || !Number.isFinite(v.re) || !Number.isFinite(v.im)) continue;
      if (Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) continue;
      const p = {
        x: view.width / 2 + (v.re - view.cx) * view.scale,
        y: view.height / 2 - (v.im - view.cy) * view.scale,
      };
      if (p.x < 0 || p.x > view.width || p.y < 0 || p.y > view.height) continue;
      total++;
      const bx = Math.max(0, Math.min(cells - 1, Math.floor((p.x / view.width) * cells)));
      const by = Math.max(0, Math.min(cells - 1, Math.floor((p.y / view.height) * cells)));
      const bucket = buckets[by * cells + bx];
      const covered = bucket.some(
        (poly) =>
          insidePolygon(p, poly) || distanceToPolygon(p, poly) <= COVER_TOLERANCE_PX,
      );
      if (!covered) uncovered++;
    }
  }
  return { total, uncovered };
}

describe('region adaptive sampling', () => {
  it(
    'keeps adaptive region geometry and coverage healthy across series and configurations',
    { timeout: 30000 },
    () => {
      const view = makeView();
      for (const config of CONFIGS) {
        for (const series of REGION_SERIES) {
          const { polygons, adaptivePolygons } = paintAndCollect(series, config, view);
          let maxAdaptiveEdge = 0;
          for (const poly of adaptivePolygons) {
            for (let i = 0; i < poly.length; i++) {
              const a = poly[i];
              const b = poly[(i + 1) % poly.length];
              maxAdaptiveEdge = Math.max(maxAdaptiveEdge, Math.hypot(a.x - b.x, a.y - b.y));
            }
          }
          if (maxAdaptiveEdge > MAX_GRID_EDGE_PX) {
            throw new Error(
              `${series.key} on ${config.name} emitted a ${maxAdaptiveEdge.toFixed(1)}px adaptive edge`,
            );
          }
          const { total, uncovered } = countUncovered(
            config,
            EVAL[series.key],
            polygons,
            view,
          );
          if (total > 0 && uncovered > 0) {
            throw new Error(
              `${series.key} on ${config.name} left ${uncovered}/${total} in-view image samples uncovered`,
            );
          }
        }
      }
    },
  );

  it('keeps folded product and dot/cross regions adaptive at high zoom', () => {
    const config = CONFIGS[0];
    for (const scale of [80, 240, 480]) {
      const view = makeView(scale);
      for (const key of ['regProd', 'regDotCross']) {
        const series = REGION_SERIES.find((entry) => entry.key === key)!;
        const { adaptivePolygons } = paintAndCollect(series, config, view);
        for (const poly of adaptivePolygons) {
          for (let i = 0; i < poly.length; i++) {
            const a = poly[i];
            const b = poly[(i + 1) % poly.length];
            const edge = Math.hypot(a.x - b.x, a.y - b.y);
            if (edge > MAX_GRID_EDGE_PX) {
              throw new Error(
                `${key} at scale ${scale} emitted a ${edge.toFixed(1)}px adaptive edge`,
              );
            }
          }
        }
      }
    }
  });
});
