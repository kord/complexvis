export interface Complex {
  re: number;
  im: number;
}

export interface Segment {
  p0: Complex;
  p1: Complex;
}

export type SegName = 'A' | 'B';
export type PowerKind = 'ab' | 'ba';

export const add = (p: Complex, q: Complex): Complex => ({ re: p.re + q.re, im: p.im + q.im });

export const sub = (p: Complex, q: Complex): Complex => ({ re: p.re - q.re, im: p.im - q.im });

export const conj = (p: Complex): Complex => ({ re: p.re, im: -p.im });

export const mul = (p: Complex, q: Complex): Complex => ({
  re: p.re * q.re - p.im * q.im,
  im: p.re * q.im + p.im * q.re,
});

export function div(p: Complex, q: Complex): Complex | null {
  const d = q.re * q.re + q.im * q.im;
  if (d === 0) return null;
  const re = (p.re * q.re + p.im * q.im) / d;
  const im = (p.im * q.re - p.re * q.im) / d;
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
}

export function cexp(z: Complex): Complex | null {
  if (z.re > 709) return null;
  const mag = Math.exp(z.re);
  const re = mag * Math.cos(z.im);
  const im = mag * Math.sin(z.im);
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
}

export function clog(z: Complex): Complex | null {
  const r = Math.hypot(z.re, z.im);
  if (r === 0) return null;
  return { re: Math.log(r), im: Math.atan2(z.im, z.re) };
}

// Principal complex square root, with a branch cut on the negative real axis.
export function csqrt(z: Complex): Complex | null {
  if (!Number.isFinite(z.re) || !Number.isFinite(z.im)) return null;
  const r = Math.hypot(z.re, z.im);
  if (r === 0) return { re: 0, im: 0 };
  const re = Math.sqrt(Math.max(0, (r + z.re) / 2));
  const im = Math.sqrt(Math.max(0, (r - z.re) / 2));
  return { re, im: z.im < 0 ? -im : im };
}

export const lerp = (p: Complex, q: Complex, t: number): Complex => ({
  re: p.re + (q.re - p.re) * t,
  im: p.im + (q.im - p.im) * t,
});

export const crossRatio = (a: Complex, b: Complex): Complex | null => div(sub(a, b), add(a, b));

export const sumAt = (A: Segment, B: Segment, t: number): Complex =>
  add(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

export const productAt = (A: Segment, B: Segment, t: number): Complex =>
  mul(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

export const quotientAt = (A: Segment, B: Segment, t: number): Complex | null =>
  div(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

export const expSumAt = (A: Segment, B: Segment, t: number): Complex | null =>
  cexp(sumAt(A, B, t));

export const logProductAt = (A: Segment, B: Segment, t: number): Complex | null =>
  clog(productAt(A, B, t));

// Principal complex power: base^exponent = exp(exponent * Log(base)).
export function cpow(base: Complex, exponent: Complex): Complex | null {
  const r = Math.hypot(base.re, base.im);
  if (r === 0) {
    return exponent.re > 0 ? { re: 0, im: 0 } : null;
  }
  const theta = Math.atan2(base.im, base.re);
  const logR = Math.log(r);
  const u = exponent.re * logR - exponent.im * theta;
  const v = exponent.re * theta + exponent.im * logR;
  if (!Number.isFinite(u) || !Number.isFinite(v) || u > 709) return null;
  const mag = Math.exp(u);
  const re = mag * Math.cos(v);
  const im = mag * Math.sin(v);
  return Number.isFinite(re) && Number.isFinite(im) ? { re, im } : null;
}

// True when the base moves across the principal branch cut (negative real
// axis) or through the origin between two samples.
export function crossesBranchCut(prev: Complex, cur: Complex): boolean {
  const mPrev = Math.hypot(prev.re, prev.im);
  const mCur = Math.hypot(cur.re, cur.im);
  const prevZero = mPrev === 0;
  const curZero = mCur === 0;
  if (prevZero !== curZero) return true;
  if (prevZero && curZero) return false;
  const cross = prev.re * cur.im - prev.im * cur.re;
  const dot = prev.re * cur.re + prev.im * cur.im;
  if (Math.abs(cross) <= 1e-9 * mPrev * mCur && dot < 0) return true;
  if (prev.im * cur.im > 0) return false;
  if (prev.im === 0 && cur.im === 0) return false;
  const t = prev.im / (prev.im - cur.im);
  const x = prev.re + (cur.re - prev.re) * t;
  return x <= 0;
}

export function crossesOriginSegment(prev: Complex, cur: Complex): boolean {
  const mPrev = Math.hypot(prev.re, prev.im);
  const mCur = Math.hypot(cur.re, cur.im);
  if (mPrev === 0 || mCur === 0) return true;
  const cross = prev.re * cur.im - prev.im * cur.re;
  const dot = prev.re * cur.re + prev.im * cur.im;
  return Math.abs(cross) <= 1e-9 * mPrev * mCur && dot <= 0;
}

interface CurveSample {
  t: number;
  raw: Complex;
  val: Complex | null;
}

const ADAPTIVE_CURVE_MAX_DEPTH = 13;

export function sampleAdaptiveCurve(
  rawAt: (t: number) => Complex,
  valueAt: (raw: Complex, t: number) => Complex | null,
  hasJump: (raw0: Complex, raw1: Complex) => boolean,
  tolerance: number,
): Complex[][] {
  const curves: Complex[][] = [];
  let current: Complex[] = [];
  const flush = () => {
    if (current.length) {
      curves.push(current);
      current = [];
    }
  };
  const sampleAt = (t: number): CurveSample => {
    const raw = rawAt(t);
    return { t, raw, val: valueAt(raw, t) };
  };

  const process = (a: CurveSample, b: CurveSample, depth: number) => {
    if (hasJump(a.raw, b.raw)) {
      if (depth < ADAPTIVE_CURVE_MAX_DEPTH) {
        const m = sampleAt((a.t + b.t) / 2);
        process(a, m, depth + 1);
        process(m, b, depth + 1);
        return;
      }
      flush();
      if (b.val) current = [b.val];
      return;
    }
    if (depth < ADAPTIVE_CURVE_MAX_DEPTH) {
      const m = sampleAt((a.t + b.t) / 2);
      let refine = !a.val || !b.val || !m.val;
      if (!refine && a.val && b.val && m.val) {
        const chordRe = (a.val.re + b.val.re) / 2;
        const chordIm = (a.val.im + b.val.im) / 2;
        if (Math.hypot(m.val.re - chordRe, m.val.im - chordIm) > tolerance) refine = true;
      }
      if (refine) {
        process(a, m, depth + 1);
        process(m, b, depth + 1);
        return;
      }
    }
    if (!a.val) {
      flush();
      if (b.val) current = [b.val];
      return;
    }
    if (!b.val) {
      flush();
      return;
    }
    if (!current.length) current = [a.val];
    current.push(b.val);
  };

  // Seed with a modest uniform grid so narrow features (for example a pole
  // near the segment or fast oscillation) cannot hide between a single pair of
  // endpoints. The adaptive passes then refine each seeded interval.
  const SEED_SEGMENTS = 32;
  const seeds: CurveSample[] = [];
  for (let i = 0; i <= SEED_SEGMENTS; i++) seeds.push(sampleAt(i / SEED_SEGMENTS));
  if (seeds[0].val) current = [seeds[0].val];
  for (let i = 0; i < SEED_SEGMENTS; i++) process(seeds[i], seeds[i + 1], 0);
  flush();
  return curves;
}

export function sampleQuotientCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => lerp(B.p0, B.p1, t),
    (den, t) => div(lerp(A.p0, A.p1, t), den),
    crossesOriginSegment,
    tolerance,
  );
}

export function sampleExpCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => sumAt(A, B, t),
    (raw) => cexp(raw),
    () => false,
    tolerance,
  );
}

export function sampleLogCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => productAt(A, B, t),
    (z) => clog(z),
    crossesBranchCut,
    tolerance,
  );
}

export function sampleReciprocalCurve(A: Segment, tolerance: number): Complex[][] {
  const one: Complex = { re: 1, im: 0 };
  return sampleAdaptiveCurve(
    (t) => lerp(A.p0, A.p1, t),
    (base) => div(one, base),
    crossesOriginSegment,
    tolerance,
  );
}

export function sampleCrossRatioCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => add(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t)),
    (den, t) => div(sub(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t)), den),
    crossesOriginSegment,
    tolerance,
  );
}

export function sampleLogSumCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => add(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t)),
    (sum) => clog(sum),
    crossesBranchCut,
    tolerance,
  );
}

export function sampleExpProductCurve(A: Segment, B: Segment, tolerance: number): Complex[][] {
  return sampleAdaptiveCurve(
    (t) => mul(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t)),
    (product) => cexp(product),
    () => false,
    tolerance,
  );
}

export function samplePowerCurve(
  kind: PowerKind,
  A: Segment,
  B: Segment,
  tolerance: number,
): Complex[][] {
  const baseSeg = kind === 'ab' ? A : B;
  const expSeg = kind === 'ab' ? B : A;
  return sampleAdaptiveCurve(
    (t) => lerp(baseSeg.p0, baseSeg.p1, t),
    (base, t) => cpow(base, lerp(expSeg.p0, expSeg.p1, t)),
    (raw0, raw1) => crossesBranchCut(raw0, raw1) || crossesOriginSegment(raw0, raw1),
    tolerance,
  );
}

export function round2(n: number): number {
  const sign = n < 0 ? -1 : 1;
  const r = (sign * Math.round(Math.abs(n) * 100)) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function fmtComplex(z: Complex): string {
  const re = round2(z.re);
  const im = round2(z.im);
  if (im === 0) return String(re);
  const imS = String(Math.abs(im));
  if (re === 0) return im < 0 ? `-${imS}i` : `${imS}i`;
  return `${re} ${im < 0 ? '-' : '+'} ${imS}i`;
}
