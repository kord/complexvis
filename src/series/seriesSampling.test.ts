import { describe, expect, it } from 'vitest';
import { lerp } from '../complex';
import type { Complex, Segment } from '../complex';
import { CURVE_TOLERANCE_PX, LINE_SERIES } from './index';
import type { LineSeriesEntry } from './types';

interface SegmentConfig {
  name: string;
  A: Segment;
  B: Segment;
}

const CONFIGS: SegmentConfig[] = [
  {
    name: 'general',
    A: { p0: { re: -3, im: 0.5 }, p1: { re: 0.5, im: 2 } },
    B: { p0: { re: 1.5, im: -2 }, p1: { re: -0.5, im: 1.5 } },
  },
  {
    name: 'branch-cut',
    A: { p0: { re: -3, im: -1 }, p1: { re: -1.5, im: 1.2 } },
    B: { p0: { re: 0.8, im: -1.8 }, p1: { re: 1.4, im: 1.6 } },
  },
  {
    name: 'near-origin',
    A: { p0: { re: -1.2, im: -0.8 }, p1: { re: 0.9, im: 1.1 } },
    B: { p0: { re: -0.9, im: 1 }, p1: { re: 1.1, im: -1.2 } },
  },
  {
    name: 'wild-power',
    A: { p0: { re: -1.05, im: 1.05 }, p1: { re: 0.65, im: -1.4 } },
    B: { p0: { re: -1.6, im: 0.55 }, p1: { re: -0.75, im: -1.4 } },
  },
  {
    name: 'real-axis',
    A: { p0: { re: -2, im: 0 }, p1: { re: 2, im: 0 } },
    B: { p0: { re: 0.5, im: -1.5 }, p1: { re: 1.5, im: 1.5 } },
  },
];

const VIEWPORT_SCALES = [0.25, 4, 64, 512];
const REFERENCE_STEPS = 1024;
const VIEW_HALF_W = 900;
const VIEW_HALF_H = 600;
const CELL = 16;
const MAX_DEVIATION_PX = 3;
const MAX_TURN_DENSITY_PX = 16;

interface ScreenPoint {
  x: number;
  y: number;
}

interface ScreenSegment {
  a: ScreenPoint;
  b: ScreenPoint;
}

interface SamplingReport {
  visibleReferencePoints: number;
  samplePoints: number;
  maxDeviationPx: number;
  maxTurnDensityPx: number;
}

function sampleReference(series: LineSeriesEntry, config: SegmentConfig): Complex[] {
  const pts: Complex[] = [];
  for (let i = 0; i <= REFERENCE_STEPS; i++) {
    const t = i / REFERENCE_STEPS;
    const a = lerp(config.A.p0, config.A.p1, t);
    const b = lerp(config.B.p0, config.B.p1, t);
    const value = series.evaluate(a, b);
    if (value && Number.isFinite(value.re) && Number.isFinite(value.im)) pts.push(value);
  }
  return pts;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function clipSegment(
  s: ScreenSegment,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): ScreenSegment | null {
  let t0 = 0;
  let t1 = 1;
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const clipEdge = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (
    !clipEdge(-dx, s.a.x - minX) ||
    !clipEdge(dx, maxX - s.a.x) ||
    !clipEdge(-dy, s.a.y - minY) ||
    !clipEdge(dy, maxY - s.a.y)
  ) {
    return null;
  }
  return {
    a: { x: s.a.x + dx * t0, y: s.a.y + dy * t0 },
    b: { x: s.a.x + dx * t1, y: s.a.y + dy * t1 },
  };
}

function distanceToSegment(p: ScreenPoint, s: ScreenSegment): number {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((p.x - s.a.x) * dx + (p.y - s.a.y) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (s.a.x + dx * t), p.y - (s.a.y + dy * t));
}

// Measures screen-space fidelity of a sampled polyline against a dense
// reference, and flags visible corners whose neighboring chords are too long
// for their turn angle (the signature of coarse/jagged curve sampling).
function measureSampling(
  series: LineSeriesEntry,
  config: SegmentConfig,
  scale: number,
): SamplingReport {
  const reference = sampleReference(series, config);
  if (!reference.length) {
    return { visibleReferencePoints: 0, samplePoints: 0, maxDeviationPx: 0, maxTurnDensityPx: 0 };
  }
  const center = {
    re: median(reference.map((p) => p.re)),
    im: median(reference.map((p) => p.im)),
  };
  const toScreen = (p: Complex): ScreenPoint => ({
    x: (p.re - center.re) * scale,
    y: (p.im - center.im) * scale,
  });
  const inView = (p: ScreenPoint) =>
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    Math.abs(p.x) <= VIEW_HALF_W &&
    Math.abs(p.y) <= VIEW_HALF_H;

  const tolerance = CURVE_TOLERANCE_PX / scale;
  const curves = series.sample({ A: config.A, B: config.B, tolerance });
  let samplePoints = 0;
  const segments: ScreenSegment[] = [];
  for (const curve of curves) {
    samplePoints += curve.length;
    for (let i = 0; i + 1 < curve.length; i++) {
      const seg = { a: toScreen(curve[i]), b: toScreen(curve[i + 1]) };
      if (!Number.isFinite(seg.a.x) || !Number.isFinite(seg.a.y)) continue;
      if (!Number.isFinite(seg.b.x) || !Number.isFinite(seg.b.y)) continue;
      if (
        Math.max(seg.a.x, seg.b.x) < -VIEW_HALF_W - CELL ||
        Math.min(seg.a.x, seg.b.x) > VIEW_HALF_W + CELL ||
        Math.max(seg.a.y, seg.b.y) < -VIEW_HALF_H - CELL ||
        Math.min(seg.a.y, seg.b.y) > VIEW_HALF_H + CELL
      ) {
        continue;
      }
      segments.push(seg);
    }
  }

  // Spatial hash of clipped segments for fast nearest-polyline queries.
  const grid = new Map<string, number[]>();
  const cellKey = (cx: number, cy: number) => `${cx},${cy}`;
  const insert = (idx: number, p: ScreenPoint) => {
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iy = cy - 1; iy <= cy + 1; iy++) {
        const key = cellKey(ix, iy);
        const list = grid.get(key);
        if (list) list.push(idx);
        else grid.set(key, [idx]);
      }
    }
  };
  for (let i = 0; i < segments.length; i++) {
    const clipped = clipSegment(segments[i], -VIEW_HALF_W, -VIEW_HALF_H, VIEW_HALF_W, VIEW_HALF_H);
    if (!clipped) continue;
    const dx = clipped.b.x - clipped.a.x;
    const dy = clipped.b.y - clipped.a.y;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len / (CELL / 2)));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      insert(i, { x: clipped.a.x + dx * t, y: clipped.a.y + dy * t });
    }
  }

  let maxDeviationPx = 0;
  let visibleReferencePoints = 0;
  for (const value of reference) {
    const p = toScreen(value);
    if (!inView(p)) continue;
    visibleReferencePoints++;
    let nearest = Infinity;
    const cx = Math.floor(p.x / CELL);
    const cy = Math.floor(p.y / CELL);
    for (let ix = cx - 1; ix <= cx + 1 && nearest > 1e-3; ix++) {
      for (let iy = cy - 1; iy <= cy + 1 && nearest > 1e-3; iy++) {
        const list = grid.get(cellKey(ix, iy));
        if (!list) continue;
        for (const idx of list) {
          const d = distanceToSegment(p, segments[idx]);
          if (d < nearest) nearest = d;
          if (nearest <= 1e-3) break;
        }
      }
    }
    maxDeviationPx = Math.max(maxDeviationPx, nearest);
  }

  let maxTurnDensityPx = 0;
  for (const curve of curves) {
    if (curve.length < 3) continue;
    const pts = curve.map(toScreen);
    for (let i = 1; i + 1 < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const c = pts[i + 1];
      if (!inView(b)) continue;
      const l1 = Math.hypot(b.x - a.x, b.y - a.y);
      const l2 = Math.hypot(c.x - b.x, c.y - b.y);
      if (!Number.isFinite(l1) || !Number.isFinite(l2) || l1 <= 0 || l2 <= 0) continue;
      const dot = ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (l1 * l2);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      maxTurnDensityPx = Math.max(maxTurnDensityPx, Math.min(l1, l2) * angle);
    }
  }

  return { visibleReferencePoints, samplePoints, maxDeviationPx, maxTurnDensityPx };
}

describe('series curve sampling quality', () => {
  it.each(LINE_SERIES.map((series) => [series.key, series] as const))(
    '%s stays within the viewport pixel budget of the reference curve',
    (key, series) => {
      const failures: string[] = [];
      for (const config of CONFIGS) {
        for (const scale of VIEWPORT_SCALES) {
          const report = measureSampling(series, config, scale);
          if (report.visibleReferencePoints === 0) continue;
          if (
            report.samplePoints === 0 ||
            !Number.isFinite(report.maxDeviationPx) ||
            report.maxDeviationPx > MAX_DEVIATION_PX
          ) {
            failures.push(
              `${key}/${config.name}@scale=${scale}: deviation=${report.maxDeviationPx.toFixed(2)}px samples=${report.samplePoints}`,
            );
          }
        }
      }
      expect(failures).toEqual([]);
    },
  );

  it.each(LINE_SERIES.map((series) => [series.key, series] as const))(
    '%s does not leave long jagged chords visible in the viewport',
    (key, series) => {
      const failures: string[] = [];
      for (const config of CONFIGS) {
        for (const scale of VIEWPORT_SCALES) {
          const report = measureSampling(series, config, scale);
          if (
            !Number.isFinite(report.maxTurnDensityPx) ||
            report.maxTurnDensityPx > MAX_TURN_DENSITY_PX
          ) {
            failures.push(
              `${key}/${config.name}@scale=${scale}: turnDensity=${report.maxTurnDensityPx.toFixed(2)}px`,
            );
          }
        }
      }
      expect(failures).toEqual([]);
    },
  );
});
