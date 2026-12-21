import { add, csqrt, lerp, mul, sub } from '../complex';
import type { Complex, Segment } from '../complex';

const scale = (z: Complex, k: number): Complex => ({ re: z.re * k, im: z.im * k });

export function markoffDiscriminant(a: Complex, b: Complex): Complex {
  const ab = mul(a, b);
  const ab2 = mul(ab, ab);
  const sumSq = add(mul(a, a), mul(b, b));
  return sub(scale(ab2, 9), scale(sumSq, 4));
}

export function markoffRoots(a: Complex, b: Complex): [Complex, Complex] | null {
  const disc = markoffDiscriminant(a, b);
  const root = csqrt(disc);
  if (!root) return null;
  const center = scale(mul(a, b), 1.5);
  const half = scale(root, 0.5);
  const re = add(center, half);
  const im = sub(center, half);
  if (!Number.isFinite(re.re) || !Number.isFinite(re.im) || !Number.isFinite(im.re) || !Number.isFinite(im.im)) {
    return null;
  }
  return [re, im];
}

export function markoffPrincipalRoot(a: Complex, b: Complex): Complex | null {
  const roots = markoffRoots(a, b);
  return roots ? roots[0] : null;
}

const MARKOFF_TRACK_STEPS = 128;

export function markoffTrackedRoots(
  A: Segment,
  B: Segment,
  alpha: number,
): [Complex, Complex] | null {
  const t = Math.min(1, Math.max(0, alpha));
  const initial = markoffRoots(A.p0, B.p0);
  if (!initial) return null;
  let tracked: [Complex, Complex] = initial;
  if (t <= 0) return tracked;
  const steps = Math.max(1, Math.ceil(MARKOFF_TRACK_STEPS * t));
  for (let i = 1; i <= steps; i++) {
    const s = (i / steps) * t;
    const pair = markoffRoots(lerp(A.p0, A.p1, s), lerp(B.p0, B.p1, s));
    if (!pair) return null;
    tracked = alignRootPair(pair, tracked);
  }
  return tracked;
}

export function markoffTrackedRoot(A: Segment, B: Segment, alpha: number): Complex | null {
  return markoffTrackedRoots(A, B, alpha)?.[0] ?? null;
}

const MARKOFF_CURVE_MAX_DEPTH = 13;
const MARKOFF_CURVE_SEED_SEGMENTS = 32;

type RootPair = [Complex, Complex];

function distComplex(p: Complex, q: Complex) {
  return Math.hypot(p.re - q.re, p.im - q.im);
}

function midpointComplex(p: Complex, q: Complex): Complex {
  return { re: (p.re + q.re) / 2, im: (p.im + q.im) / 2 };
}

function alignRootPair(pair: RootPair, reference: RootPair): RootPair {
  const direct = distComplex(pair[0], reference[0]) + distComplex(pair[1], reference[1]);
  const swapped = distComplex(pair[1], reference[0]) + distComplex(pair[0], reference[1]);
  return swapped < direct ? [pair[1], pair[0]] : pair;
}

function alignRootPairBetween(pair: RootPair, a: RootPair, b: RootPair): RootPair {
  const direct =
    distComplex(pair[0], a[0]) +
    distComplex(pair[1], a[1]) +
    distComplex(pair[0], b[0]) +
    distComplex(pair[1], b[1]);
  const swapped =
    distComplex(pair[1], a[0]) +
    distComplex(pair[0], a[1]) +
    distComplex(pair[1], b[0]) +
    distComplex(pair[0], b[1]);
  return swapped < direct ? [pair[1], pair[0]] : pair;
}

export function sampleMarkoffRoots(A: Segment, B: Segment, tolerance: number): Complex[][] {
  const sampleAt = (t: number): RootPair | null =>
    markoffRoots(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

  const seeds: { t: number; roots: RootPair | null }[] = [];
  let previous: RootPair | null = null;
  for (let i = 0; i <= MARKOFF_CURVE_SEED_SEGMENTS; i++) {
    const t = i / MARKOFF_CURVE_SEED_SEGMENTS;
    let roots = sampleAt(t);
    if (roots) {
      roots = previous ? alignRootPair(roots, previous) : roots;
      previous = roots;
    } else {
      previous = null;
    }
    seeds.push({ t, roots });
  }

  const curves: Complex[][] = [];
  let branch0: Complex[] = [];
  let branch1: Complex[] = [];
  const flush = () => {
    if (branch0.length > 1) curves.push(branch0);
    if (branch1.length > 1) curves.push(branch1);
    branch0 = [];
    branch1 = [];
  };
  const add = (roots: RootPair | null) => {
    if (!roots) {
      flush();
      return;
    }
    branch0.push(roots[0]);
    branch1.push(roots[1]);
  };

  const process = (
    a: { t: number; roots: RootPair | null },
    b: { t: number; roots: RootPair | null },
    depth: number,
  ) => {
    if (!a.roots || !b.roots) {
      if (depth < MARKOFF_CURVE_MAX_DEPTH) {
        const t = (a.t + b.t) / 2;
        let raw = sampleAt(t);
        if (raw && a.roots) raw = alignRootPair(raw, a.roots);
        else if (raw && b.roots) raw = alignRootPair(raw, b.roots);
        const mid = { t, roots: raw };
        process(a, mid, depth + 1);
        process(mid, b, depth + 1);
        return;
      }
      add(null);
      add(b.roots);
      return;
    }
    const t = (a.t + b.t) / 2;
    const raw = sampleAt(t);
    if (raw) {
      const midRoots = alignRootPairBetween(raw, a.roots, b.roots);
      if (depth < MARKOFF_CURVE_MAX_DEPTH) {
        const mid0 = midpointComplex(a.roots[0], b.roots[0]);
        const mid1 = midpointComplex(a.roots[1], b.roots[1]);
        const needRefine =
          distComplex(midRoots[0], mid0) > tolerance ||
          distComplex(midRoots[1], mid1) > tolerance;
        if (needRefine) {
          const mid = { t, roots: midRoots };
          process(a, mid, depth + 1);
          process(mid, b, depth + 1);
          return;
        }
      }
    } else if (depth < MARKOFF_CURVE_MAX_DEPTH) {
      const mid = { t, roots: null };
      process(a, mid, depth + 1);
      process(mid, b, depth + 1);
      return;
    }
    add(b.roots);
  };

  add(seeds[0].roots);
  for (let i = 0; i < MARKOFF_CURVE_SEED_SEGMENTS; i++) {
    process(seeds[i], seeds[i + 1], 0);
  }
  flush();
  return curves;
}
