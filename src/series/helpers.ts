import { cexp, div, lerp, mul, sub } from '../complex';
import type { Complex, Segment } from '../complex';

export function isSimpleQuad(p: { x: number; y: number }[]): boolean {
  const cross = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const intersects = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
    d: { x: number; y: number },
  ) => {
    const d1 = cross(a, b, c);
    const d2 = cross(a, b, d);
    const d3 = cross(c, d, a);
    const d4 = cross(c, d, b);
    return d1 * d2 < 0 && d3 * d4 < 0;
  };
  return !intersects(p[0], p[1], p[2], p[3]) && !intersects(p[1], p[2], p[3], p[0]);
}

export function isSimplePolygon(points: { x: number; y: number }[]): boolean {
  const n = points.length;
  if (n < 3) return false;
  const cross = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const intersects = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
    d: { x: number; y: number },
  ) => {
    const minABx = Math.min(a.x, b.x);
    const maxABx = Math.max(a.x, b.x);
    const minABy = Math.min(a.y, b.y);
    const maxABy = Math.max(a.y, b.y);
    const minCDx = Math.min(c.x, d.x);
    const maxCDx = Math.max(c.x, d.x);
    const minCDy = Math.min(c.y, d.y);
    const maxCDy = Math.max(c.y, d.y);
    if (maxABx < minCDx || maxCDx < minABx || maxABy < minCDy || maxCDy < minABy) return false;
    const d1 = cross(a, b, c);
    const d2 = cross(a, b, d);
    const d3 = cross(c, d, a);
    const d4 = cross(c, d, b);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
      return true;
    }
    const onSegment = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) =>
      Math.min(p.x, q.x) - 1e-9 <= r.x &&
      r.x <= Math.max(p.x, q.x) + 1e-9 &&
      Math.min(p.y, q.y) - 1e-9 <= r.y &&
      r.y <= Math.max(p.y, q.y) + 1e-9;
    if (Math.abs(d1) <= 1e-9 && onSegment(a, b, c)) return true;
    if (Math.abs(d2) <= 1e-9 && onSegment(a, b, d)) return true;
    if (Math.abs(d3) <= 1e-9 && onSegment(c, d, a)) return true;
    if (Math.abs(d4) <= 1e-9 && onSegment(c, d, b)) return true;
    return false;
  };
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || j === (i + 1) % n) continue;
      const c = points[j];
      const d = points[(j + 1) % n];
      if (intersects(a, b, c, d)) return false;
    }
  }
  return true;
}

export function quadContainsOrigin(corners: Complex[]): boolean {
  if (corners.length < 3) return false;
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const a = corners[i];
    const b = corners[j];
    if (
      a.im > 0 !== b.im > 0 &&
      0 < ((b.re - a.re) * -a.im) / (b.im - a.im) + a.re
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function productMapHasFold(A: Segment, bSeg: Segment): boolean {
  const da = sub(A.p1, A.p0);
  const db = sub(bSeg.p1, bSeg.p0);
  const samples = 9;
  let sign = 0;
  for (let i = 0; i < samples; i++) {
    const a = lerp(A.p0, A.p1, (i + 0.5) / samples);
    for (let j = 0; j < samples; j++) {
      const b = lerp(bSeg.p0, bSeg.p1, (j + 0.5) / samples);
      const dAlpha = mul(da, b);
      const dBeta = mul(a, db);
      const mag = Math.hypot(dAlpha.re, dAlpha.im) * Math.hypot(dBeta.re, dBeta.im);
      if (!(mag > 0)) return true;
      const det = dAlpha.re * dBeta.im - dAlpha.im * dBeta.re;
      if (Math.abs(det) < 1e-9 * mag) return true;
      const currentSign = det > 0 ? 1 : -1;
      if (sign === 0) sign = currentSign;
      else if (sign !== currentSign) return true;
    }
  }
  return false;
}

export function distanceFromOriginToSegment(seg: Segment): number {
  const dx = seg.p1.re - seg.p0.re;
  const dy = seg.p1.im - seg.p0.im;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? -(seg.p0.re * dx + seg.p0.im * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(seg.p0.re + t * dx, seg.p0.im + t * dy);
}

export function branchLog(base: Complex, cutSide: number): Complex | null {
  const r = Math.hypot(base.re, base.im);
  if (r === 0) return null;
  const onNegativeAxis = Math.abs(base.im) <= 1e-12 && base.re < 0;
  const arg = onNegativeAxis && cutSide !== 0 ? cutSide * Math.PI : Math.atan2(base.im, base.re);
  return { re: Math.log(r), im: arg };
}

export function branchPower(base: Complex, exponent: Complex, cutSide: number): Complex | null {
  const logBase = branchLog(base, cutSide);
  if (!logBase) return exponent.re > 0 ? { re: 0, im: 0 } : null;
  return cexp(mul(exponent, logBase));
}

export function basePowerIntervals(seg: Segment): { t0: number; t1: number; cutSide: number }[] {
  const cuts: number[] = [];
  const y0 = seg.p0.im;
  const y1 = seg.p1.im;
  const dy = y1 - y0;
  if (Math.abs(dy) < 1e-12) {
    if (Math.abs(y0) < 1e-12) {
      const x0 = seg.p0.re;
      const x1 = seg.p1.re;
      const dx = x1 - x0;
      if (Math.abs(dx) > 1e-14) {
        const tZero = -x0 / dx;
        if (tZero > 1e-9 && tZero < 1 - 1e-9) cuts.push(tZero);
      }
    }
  } else {
    const t = -y0 / dy;
    if (t > 1e-9 && t < 1 - 1e-9) {
      const x = seg.p0.re + t * (seg.p1.re - seg.p0.re);
      if (x <= 0) cuts.push(t);
    }
  }
  const bounds = [0, ...cuts, 1];
  const intervals: { t0: number; t1: number; cutSide: number }[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const t0 = bounds[i];
    const t1 = bounds[i + 1];
    const mid = lerp(seg.p0, seg.p1, (t0 + t1) / 2);
    const cutSide = mid.im < -1e-12 ? -1 : 1;
    intervals.push({ t0, t1, cutSide });
  }
  return intervals;
}

export function powerOrientationConsistent(
  baseSeg: Segment,
  expSeg: Segment,
  t0: number,
  t1: number,
  cutSide: number,
): boolean {
  const baseDeriv = sub(baseSeg.p1, baseSeg.p0);
  const expDeriv = sub(expSeg.p1, expSeg.p0);
  const one: Complex = { re: 1, im: 0 };
  let sign = 0;
  const samples = 7;
  for (let i = 0; i < samples; i++) {
    const s = t0 + ((i + 0.5) / samples) * (t1 - t0);
    const base = lerp(baseSeg.p0, baseSeg.p1, s);
    const logBase = branchLog(base, cutSide);
    const invBase = div(one, base);
    if (!logBase || !invBase) return false;
    for (let j = 0; j < samples; j++) {
      const e = (j + 0.5) / samples;
      const exponent = lerp(expSeg.p0, expSeg.p1, e);
      const partialS = mul(exponent, mul(baseDeriv, invBase));
      const partialE = mul(expDeriv, logBase);
      const mag = Math.hypot(partialS.re, partialS.im) * Math.hypot(partialE.re, partialE.im);
      if (!(mag > 0)) return false;
      const det = partialS.re * partialE.im - partialS.im * partialE.re;
      if (Math.abs(det) < 1e-9 * mag) return false;
      const currentSign = det > 0 ? 1 : -1;
      if (sign === 0) sign = currentSign;
      else if (sign !== currentSign) return false;
    }
  }
  return sign !== 0;
}
