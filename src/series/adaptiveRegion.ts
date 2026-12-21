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
const ADAPTIVE_PAIR_MAX_DEPTH = 12;
const ADAPTIVE_PAIR_NULL_MAX_DEPTH = ADAPTIVE_MAX_DEPTH;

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

export interface AdaptivePairRegionGridOptions {
  N: number;
  segA: Segment;
  segB: Segment;
  evalFn: (a: Complex, b: Complex) => [Complex, Complex] | null;
  toScreen: (p: Complex) => ScreenPoint;
  addQuad: (s00: ScreenPoint, s10: ScreenPoint, s11: ScreenPoint, s01: ScreenPoint) => void;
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

type ScreenPair = [ScreenPoint, ScreenPoint];

function alignPair(pair: ScreenPair, reference: ScreenPair): ScreenPair {
  const direct =
    Math.hypot(pair[0].x - reference[0].x, pair[0].y - reference[0].y) +
    Math.hypot(pair[1].x - reference[1].x, pair[1].y - reference[1].y);
  const swapped =
    Math.hypot(pair[1].x - reference[0].x, pair[1].y - reference[0].y) +
    Math.hypot(pair[0].x - reference[1].x, pair[0].y - reference[1].y);
  return swapped < direct ? [pair[1], pair[0]] : pair;
}

export function paintAdaptivePairRegionGrid(options: AdaptivePairRegionGridOptions) {
  const { N, segA, segB, evalFn, toScreen, addQuad, width, height } = options;
  const maxDepth = ADAPTIVE_PAIR_MAX_DEPTH;
  const nullMaxDepth = ADAPTIVE_PAIR_NULL_MAX_DEPTH;

  const midpoint = (p: Complex, q: Complex): Complex => ({
    re: (p.re + q.re) / 2,
    im: (p.im + q.im) / 2,
  });
  const dist = (p: ScreenPoint, q: ScreenPoint) => Math.hypot(p.x - q.x, p.y - q.y);
  const evalPair = (a: Complex, b: Complex): ScreenPair | null => {
    const roots = evalFn(a, b);
    if (!roots) return null;
    if (
      Math.hypot(roots[0].re, roots[0].im) > REGION_MAGNITUDE_LIMIT ||
      Math.hypot(roots[1].re, roots[1].im) > REGION_MAGNITUDE_LIMIT
    ) {
      return null;
    }
    const s0 = toScreen(roots[0]);
    const s1 = toScreen(roots[1]);
    if (
      !Number.isFinite(s0.x) ||
      !Number.isFinite(s0.y) ||
      !Number.isFinite(s1.x) ||
      !Number.isFinite(s1.y)
    ) {
      return null;
    }
    return [s0, s1];
  };

  const canCull = width !== undefined && height !== undefined;
  const sheetCulled = (points: ScreenPoint[]) =>
    canCull && outsideSameSide(points, width, height);

  const subdivide = (a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) => {
    const ma = midpoint(a0, a1);
    const mb = midpoint(b0, b1);
    const next = depth + 1;
    addCell(a0, b0, ma, mb, next);
    addCell(ma, b0, a1, mb, next);
    addCell(a0, mb, ma, b1, next);
    addCell(ma, mb, a1, b1, next);
  };

  function addCell(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
    const raw00 = evalPair(a0, b0);
    const raw10 = evalPair(a1, b0);
    const raw11 = evalPair(a1, b1);
    const raw01 = evalPair(a0, b1);
    if (!raw00 || !raw10 || !raw11 || !raw01) {
      if (depth < nullMaxDepth) subdivide(a0, b0, a1, b1, depth);
      return;
    }
    const ma = midpoint(a0, a1);
    const mb = midpoint(b0, b1);
    if (depth >= maxDepth) {
      const rawCenter = evalPair(ma, mb);
      const reference = rawCenter ?? raw00;
      const corners: [ScreenPair, ScreenPair, ScreenPair, ScreenPair] = [
        alignPair(raw00, reference),
        alignPair(raw10, reference),
        alignPair(raw11, reference),
        alignPair(raw01, reference),
      ];
      for (const sheet of [0, 1] as const) {
        const points = [
          corners[0][sheet],
          corners[1][sheet],
          corners[2][sheet],
          corners[3][sheet],
          ...(rawCenter ? [rawCenter[sheet]] : []),
        ];
        if (sheetCulled(points)) continue;
        addQuad(corners[0][sheet], corners[1][sheet], corners[2][sheet], corners[3][sheet]);
      }
      return;
    }

    const rawCenter = evalPair(ma, mb);
    const rawM0 = evalPair(ma, b0);
    const rawM1 = evalPair(a1, mb);
    const rawM2 = evalPair(ma, b1);
    const rawM3 = evalPair(a0, mb);
    if (!rawCenter || !rawM0 || !rawM1 || !rawM2 || !rawM3) {
      if (depth < nullMaxDepth) subdivide(a0, b0, a1, b1, depth);
      return;
    }

    const center = rawCenter;
    const s00 = alignPair(raw00, center);
    const s10 = alignPair(raw10, center);
    const s11 = alignPair(raw11, center);
    const s01 = alignPair(raw01, center);
    const m0 = alignPair(rawM0, center);
    const m1 = alignPair(rawM1, center);
    const m2 = alignPair(rawM2, center);
    const m3 = alignPair(rawM3, center);
    const corners: [ScreenPair, ScreenPair, ScreenPair, ScreenPair] = [s00, s10, s11, s01];
    const mids: [ScreenPair, ScreenPair, ScreenPair, ScreenPair] = [m0, m1, m2, m3];

    const sheetCull: [boolean, boolean] = [false, false];
    const sheetNeedRefine: [boolean, boolean] = [false, false];
    for (const sheet of [0, 1] as const) {
      const sheetPoints = [
        corners[0][sheet],
        corners[1][sheet],
        corners[2][sheet],
        corners[3][sheet],
        mids[0][sheet],
        mids[1][sheet],
        mids[2][sheet],
        mids[3][sheet],
        center[sheet],
      ];
      sheetCull[sheet] = sheetCulled(sheetPoints);
      if (sheetCull[sheet]) continue;
      let needRefine = false;
      for (let k = 0; k < 4; k++) {
        const p = corners[k][sheet];
        const q = corners[(k + 1) % 4][sheet];
        if (dist(p, q) > ADAPTIVE_MAX_EDGE_PX) {
          needRefine = true;
          break;
        }
        const chordMid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
        if (dist(mids[k][sheet], chordMid) > ADAPTIVE_MAX_DEVIATION_PX) {
          needRefine = true;
          break;
        }
      }
      if (!needRefine) {
        const cx = (s00[sheet].x + s10[sheet].x + s11[sheet].x + s01[sheet].x) / 4;
        const cy = (s00[sheet].y + s10[sheet].y + s11[sheet].y + s01[sheet].y) / 4;
        if (dist(center[sheet], { x: cx, y: cy }) > ADAPTIVE_MAX_DEVIATION_PX) {
          needRefine = true;
        }
      }
      sheetNeedRefine[sheet] = needRefine;
    }

    if (sheetNeedRefine[0] || sheetNeedRefine[1]) {
      subdivide(a0, b0, a1, b1, depth);
      return;
    }
    for (const sheet of [0, 1] as const) {
      if (sheetCull[sheet]) continue;
      addQuad(corners[0][sheet], corners[1][sheet], corners[2][sheet], corners[3][sheet]);
    }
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
