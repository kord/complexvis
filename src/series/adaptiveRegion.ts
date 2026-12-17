import { lerp } from '../complex';
import type { Complex, Segment } from '../complex';
import {
  ADAPTIVE_MAX_DEPTH,
  ADAPTIVE_MAX_DEVIATION_PX,
  ADAPTIVE_MAX_EDGE_PX,
  REGION_MAGNITUDE_LIMIT,
} from './types';

const ADAPTIVE_GRID_MAX_DEPTH = 16;
const ADAPTIVE_GRID_JUMP_MAX_DEPTH = 8;
const ADAPTIVE_GRID_NULL_MAX_DEPTH = ADAPTIVE_MAX_DEPTH;
const ADAPTIVE_GRID_CULL_MARGIN = 64;

interface ScreenPoint {
  x: number;
  y: number;
}

export interface AdaptiveRegionGridOptions {
  N: number;
  segA: Segment;
  segB: Segment;
  evalFn: (a: Complex, b: Complex) => Complex | null;
  toScreen: (p: Complex) => ScreenPoint;
  addQuad: (s00: ScreenPoint, s10: ScreenPoint, s11: ScreenPoint, s01: ScreenPoint) => void;
  hasJump?: (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => boolean;
  width?: number;
  height?: number;
}

function outsideSameSide(pts: ScreenPoint[], width: number, height: number): boolean {
  const left = -ADAPTIVE_GRID_CULL_MARGIN;
  const right = width + ADAPTIVE_GRID_CULL_MARGIN;
  const top = -ADAPTIVE_GRID_CULL_MARGIN;
  const bottom = height + ADAPTIVE_GRID_CULL_MARGIN;
  return (
    pts.every((p) => p.x < left) ||
    pts.every((p) => p.x > right) ||
    pts.every((p) => p.y < top) ||
    pts.every((p) => p.y > bottom)
  );
}

export function paintAdaptiveRegionGrid(options: AdaptiveRegionGridOptions) {
  const { N, segA, segB, evalFn, toScreen, addQuad, hasJump, width, height } = options;
  const maxDepth = ADAPTIVE_GRID_MAX_DEPTH;
  const jumpMaxDepth = ADAPTIVE_GRID_JUMP_MAX_DEPTH;
  const nullMaxDepth = ADAPTIVE_GRID_NULL_MAX_DEPTH;

  const midpoint = (p: Complex, q: Complex): Complex => ({
    re: (p.re + q.re) / 2,
    im: (p.im + q.im) / 2,
  });
  const dist = (p: ScreenPoint, q: ScreenPoint) => Math.hypot(p.x - q.x, p.y - q.y);
  const evalScreen = (a: Complex, b: Complex) => {
    const v = evalFn(a, b);
    if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return null;
    return toScreen(v);
  };

  const subdivide = (a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) => {
    const ma = midpoint(a0, a1);
    const mb = midpoint(b0, b1);
    const next = depth + 1;
    addCell(a0, b0, ma, mb, next);
    addCell(ma, b0, a1, mb, next);
    addCell(a0, mb, ma, b1, next);
    addCell(ma, mb, a1, b1, next);
  };

  const canCull = width !== undefined && height !== undefined;
  const isCulled = (
    a0: Complex,
    b0: Complex,
    a1: Complex,
    b1: Complex,
    s00: ScreenPoint,
    s10: ScreenPoint,
    s11: ScreenPoint,
    s01: ScreenPoint,
    m0: ScreenPoint,
    m1: ScreenPoint,
    m2: ScreenPoint,
    m3: ScreenPoint,
  ) => {
    if (!canCull) return false;
    const perimeter = [s00, s10, s11, s01, m0, m1, m2, m3];
    if (!outsideSameSide(perimeter, width, height)) return false;

    const ma = midpoint(a0, a1);
    const mb = midpoint(b0, b1);
    const probes = [
      evalScreen(ma, mb),
      evalScreen(lerp(a0, a1, 0.25), lerp(b0, b1, 0.25)),
      evalScreen(lerp(a0, a1, 0.75), lerp(b0, b1, 0.25)),
      evalScreen(lerp(a0, a1, 0.75), lerp(b0, b1, 0.75)),
      evalScreen(lerp(a0, a1, 0.25), lerp(b0, b1, 0.75)),
    ];
    if (probes.some((p) => !p)) return false;
    return outsideSameSide([...perimeter, ...(probes as ScreenPoint[])], width, height);
  };

  function addCell(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
    if (hasJump && hasJump(a0, b0, a1, b1)) {
      if (depth >= jumpMaxDepth) return;
      subdivide(a0, b0, a1, b1, depth);
      return;
    }
    const s00 = evalScreen(a0, b0);
    const s10 = evalScreen(a1, b0);
    const s11 = evalScreen(a1, b1);
    const s01 = evalScreen(a0, b1);
    if (!s00 || !s10 || !s11 || !s01) {
      if (depth < nullMaxDepth) subdivide(a0, b0, a1, b1, depth);
      return;
    }
    if (depth < maxDepth) {
      const ma = midpoint(a0, a1);
      const mb = midpoint(b0, b1);
      const m0 = evalScreen(ma, b0);
      const m1 = evalScreen(a1, mb);
      const m2 = evalScreen(ma, b1);
      const m3 = evalScreen(a0, mb);
      if (m0 && m1 && m2 && m3 && isCulled(a0, b0, a1, b1, s00, s10, s11, s01, m0, m1, m2, m3)) {
        return;
      }

      let needA = !m0 || !m2;
      let needB = !m1 || !m3;
      if (!needA && m0 && m2) {
        if (
          dist(s00, s10) > ADAPTIVE_MAX_EDGE_PX ||
          dist(s01, s11) > ADAPTIVE_MAX_EDGE_PX ||
          dist(m0, { x: (s00.x + s10.x) / 2, y: (s00.y + s10.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX ||
          dist(m2, { x: (s01.x + s11.x) / 2, y: (s01.y + s11.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX
        ) {
          needA = true;
        }
      }
      if (!needB && m1 && m3) {
        if (
          dist(s00, s01) > ADAPTIVE_MAX_EDGE_PX ||
          dist(s10, s11) > ADAPTIVE_MAX_EDGE_PX ||
          dist(m1, { x: (s10.x + s11.x) / 2, y: (s10.y + s11.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX ||
          dist(m3, { x: (s00.x + s01.x) / 2, y: (s00.y + s01.y) / 2 }) > ADAPTIVE_MAX_DEVIATION_PX
        ) {
          needB = true;
        }
      }
      if (needA || needB) {
        const next = depth + 1;
        if (needA && needB) {
          subdivide(a0, b0, a1, b1, depth);
        } else if (needA) {
          addCell(a0, b0, ma, b1, next);
          addCell(ma, b0, a1, b1, next);
        } else {
          addCell(a0, b0, a1, mb, next);
          addCell(a0, mb, a1, b1, next);
        }
        return;
      }
    }
    addQuad(s00, s10, s11, s01);
  }

  for (let i = 0; i < N; i++) {
    const a0 = lerp(segA.p0, segA.p1, i / N);
    const a1 = lerp(segA.p0, segA.p1, (i + 1) / N);
    for (let j = 0; j < N; j++) {
      const b0 = lerp(segB.p0, segB.p1, j / N);
      const b1 = lerp(segB.p0, segB.p1, (j + 1) / N);
      addCell(a0, b0, a1, b1, 0);
    }
  }
}
