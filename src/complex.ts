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

export const mul = (p: Complex, q: Complex): Complex => ({
  re: p.re * q.re - p.im * q.im,
  im: p.re * q.im + p.im * q.re,
});

export const lerp = (p: Complex, q: Complex, t: number): Complex => ({
  re: p.re + (q.re - p.re) * t,
  im: p.im + (q.im - p.im) * t,
});

export const sumAt = (A: Segment, B: Segment, t: number): Complex =>
  add(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

export const productAt = (A: Segment, B: Segment, t: number): Complex =>
  mul(lerp(A.p0, A.p1, t), lerp(B.p0, B.p1, t));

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

export function samplePowerCurve(kind: PowerKind, N: number, A: Segment, B: Segment): Complex[][] {
  const curves: Complex[][] = [];
  let current: Complex[] = [];
  let prevBase: Complex | null = null;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = lerp(A.p0, A.p1, t);
    const b = lerp(B.p0, B.p1, t);
    const base = kind === 'ab' ? a : b;
    const exponent = kind === 'ab' ? b : a;
    const val = cpow(base, exponent);
    const broken = prevBase !== null && crossesBranchCut(prevBase, base);
    if (val === null || broken) {
      if (current.length) {
        curves.push(current);
        current = [];
      }
      prevBase = base;
      if (val === null) continue;
    }
    current.push(val);
    prevBase = base;
  }
  if (current.length) curves.push(current);
  return curves;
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
