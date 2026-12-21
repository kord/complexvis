import { describe, expect, it } from 'vitest';
import { add, clog, lerp, mul } from '../complex';
import type { Complex, Segment } from '../complex';
import { paintPrincipalLogRegion } from './logRegionShared';
import type { RegionContext } from './types';

const A: Segment = {
  p0: { re: 0.11372276238691505, im: 0.4003398400671603 },
  p1: { re: -0.5750120166723713, im: -2.0365754201145707 },
};
const B: Segment = {
  p0: { re: -0.12251174737396903, im: 0.5070995406176461 },
  p1: { re: 0.3644623358931869, im: -0.3443264955814156 },
};
const B2: Segment = {
  p0: { re: -0.12251174737396903, im: 0.5070995406176461 },
  p1: { re: -1.0735939437944326, im: -2.0098559542478833 },
};

interface View {
  width: number;
  height: number;
  cx: number;
  cy: number;
  scale: number;
}

function paintPolygons(
  A: Segment,
  B: Segment,
  combine: (a: Complex, b: Complex) => Complex,
  view: View,
) {
  const polygons: { x: number; y: number }[][] = [];
  const canvas = {
    beginPath() {},
    fill() {},
  } as unknown as CanvasRenderingContext2D;
  const ctx: RegionContext = {
    A,
    B,
    tolerance: 1.25 / view.scale,
    toScreen: (p) => ({
      x: view.width / 2 + (p.re - view.cx) * view.scale,
      y: view.height / 2 - (p.im - view.cy) * view.scale,
    }),
    addScreenPolygon: (_c, pts) => {
      polygons.push(pts.map((p) => ({ ...p })));
      return true;
    },
    addScreenPath: () => false,
    sampleBoundaryPath: () => null,
    drawAdaptiveRegion: () => {},
    drawAdaptivePairRegion: () => {},
  };
  paintPrincipalLogRegion(ctx, canvas, combine);
  return { polygons, ctx };
}

function pointInPolygon(p: { x: number; y: number }, poly: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

function maxEdgeLength(polygons: { x: number; y: number }[][]): number {
  let max = 0;
  for (const poly of polygons) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      max = Math.max(max, Math.hypot(a.x - b.x, a.y - b.y));
    }
  }
  return max;
}

describe('principal Log region sampling', () => {
  it('resolves the near-zero product cusp at high zoom', () => {
    const { polygons } = paintPolygons(A, B, mul, {
      width: 900,
      height: 600,
      cx: -6.6,
      cy: 0.5,
      scale: 500,
    });
    expect(polygons.length).toBeGreaterThan(500);
    expect(maxEdgeLength(polygons)).toBeLessThan(40);
  });

  it('keeps Log(A + B) cells within the pixel budget', () => {
    const { polygons } = paintPolygons(A, B, add, {
      width: 900,
      height: 600,
      cx: -1,
      cy: 0.5,
      scale: 120,
    });
    expect(polygons.length).toBeGreaterThan(100);
    expect(maxEdgeLength(polygons)).toBeLessThan(40);
  });

  it('covers the Log curve through a branch-cut cusp without coarse cut cells', () => {
    const view: View = {
      width: 1281,
      height: 952,
      cx: -7.253036482217581,
      cy: 1.5390696075391557,
      scale: 236.1832763705072,
    };
    const { polygons, ctx } = paintPolygons(A, B2, mul, view);
    expect(maxEdgeLength(polygons)).toBeLessThan(40);
    for (let k = 0; k <= 20; k++) {
      const t = 0.158 + (0.014 * k) / 20;
      const value = clog(mul(lerp(A.p0, A.p1, t), lerp(B2.p0, B2.p1, t)));
      expect(value).not.toBeNull();
      if (!value) continue;
      const screenPoint = ctx.toScreen(value);
      const covered = polygons.some((poly) => pointInPolygon(screenPoint, poly));
      expect(covered, `curve point at alpha=${t}`).toBe(true);
    }
  });
});
