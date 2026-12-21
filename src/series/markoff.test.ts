import { describe, expect, it } from 'vitest';
import type { Complex, Segment } from '../complex';
import { add, lerp, mul } from '../complex';
import {
  markoffDiscriminant,
  markoffPrincipalRoot,
  markoffRoots,
  markoffTrackedRoots,
  sampleMarkoffRoots,
} from './markoff';

function residual(a: Complex, b: Complex, c: Complex): number {
  const lhs = add(add(mul(a, a), mul(b, b)), mul(c, c));
  const rhs = mul({ re: 3, im: 0 }, mul(mul(a, b), c));
  return Math.hypot(lhs.re - rhs.re, lhs.im - rhs.im);
}

describe('Markoff c roots', () => {
  it('solves c² - 3ab·c + (a² + b²) = 0 for real and complex pairs', () => {
    const pairs: [Complex, Complex][] = [
      [{ re: 1, im: 0 }, { re: 1, im: 0 }],
      [{ re: 1, im: 0 }, { re: 2, im: 0 }],
      [{ re: 0.8, im: 0.3 }, { re: -1.1, im: 0.6 }],
      [{ re: -0.4, im: -0.9 }, { re: 0.7, im: -0.2 }],
    ];
    for (const [a, b] of pairs) {
      const roots = markoffRoots(a, b);
      expect(roots).not.toBeNull();
      if (!roots) continue;
      expect(residual(a, b, roots[0])).toBeLessThan(1e-9);
      expect(residual(a, b, roots[1])).toBeLessThan(1e-9);
    }
  });

  it('returns both real roots in principal-first order', () => {
    const roots = markoffRoots({ re: 1, im: 0 }, { re: 2, im: 0 });
    expect(roots).not.toBeNull();
    if (!roots) return;
    expect(roots[0].re).toBeCloseTo(5, 12);
    expect(roots[0].im).toBeCloseTo(0, 12);
    expect(roots[1].re).toBeCloseTo(1, 12);
    expect(roots[1].im).toBeCloseTo(0, 12);
  });

  it('meets at a double root when the discriminant vanishes', () => {
    const t = Math.sqrt(8) / 3;
    const a = { re: t, im: 0 };
    const b = { re: t, im: 0 };
    const disc = markoffDiscriminant(a, b);
    expect(Math.hypot(disc.re, disc.im)).toBeLessThan(1e-12);
    const roots = markoffRoots(a, b);
    expect(roots).not.toBeNull();
    if (!roots) return;
    expect(roots[0].re).toBeCloseTo(roots[1].re, 6);
    expect(roots[0].im).toBeCloseTo(roots[1].im, 6);
    expect(markoffPrincipalRoot(a, b)?.re).toBeCloseTo(roots[0].re, 12);
  });

  it('samples both quadratic branches along a segment pair', () => {
    const A: Segment = { p0: { re: 1, im: 0.1 }, p1: { re: 1.4, im: -0.2 } };
    const B: Segment = { p0: { re: 1.5, im: 0.2 }, p1: { re: 1.2, im: -0.4 } };
    const curves = sampleMarkoffRoots(A, B, 1e-3);
    expect(curves.length).toBeGreaterThanOrEqual(2);
    expect(curves.every((curve) => curve.length > 1)).toBe(true);
  });

  it('keeps both branches continuous across the square-root branch cut', () => {
    const A: Segment = {
      p0: { re: -1.709474111691061, im: 0.2732458585495419 },
      p1: { re: -4.245524423273907, im: 2.553843353379898 },
    };
    const B: Segment = {
      p0: { re: 1.1942617876557595, im: 0.7462824769693257 },
      p1: { re: -2.0832538093028847, im: -0.4031958556632987 },
    };
    const curves = sampleMarkoffRoots(A, B, Number.POSITIVE_INFINITY);
    expect(curves).toHaveLength(2);
    for (const curve of curves) {
      expect(curve).toHaveLength(33);
      // α ≈ 0.53125 and α ≈ 0.5625 straddle the discriminant branch cut;
      // a branch-label swap would produce a jump of about 4.5 here.
      const before = curve[17];
      const after = curve[18];
      expect(Math.hypot(before.re - after.re, before.im - after.im)).toBeLessThan(2);
    }
  });

  it('tracks both roots continuously across the branch cut at α ≈ 0.54', () => {
    const A: Segment = {
      p0: { re: -1.709474111691061, im: 0.2732458585495419 },
      p1: { re: -4.245524423273907, im: 2.553843353379898 },
    };
    const B: Segment = {
      p0: { re: 1.1942617876557595, im: 0.7462824769693257 },
      p1: { re: -2.0832538093028847, im: -0.4031958556632987 },
    };
    let previous = markoffTrackedRoots(A, B, 0.5);
    expect(previous).not.toBeNull();
    if (!previous) return;
    for (let i = 1; i <= 20; i++) {
      const t = 0.5 + (0.1 * i) / 20;
      const current = markoffTrackedRoots(A, B, t);
      expect(current, `tracked roots at alpha=${t}`).not.toBeNull();
      if (!current) continue;
      const a = lerp(A.p0, A.p1, t);
      const b = lerp(B.p0, B.p1, t);
      for (let branch = 0; branch < 2; branch++) {
        expect(residual(a, b, current[branch])).toBeLessThan(1e-8);
        expect(
          Math.hypot(
            current[branch].re - previous[branch].re,
            current[branch].im - previous[branch].im,
          ),
        ).toBeLessThan(0.5);
      }
      previous = current;
    }
  });
});
