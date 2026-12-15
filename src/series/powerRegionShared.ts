import { cpow, lerp } from '../complex';
import type { Complex, PowerKind } from '../complex';
import {
  basePowerIntervals,
  branchPower,
  powerOrientationConsistent,
} from './helpers';
import { ADAPTIVE_REGION_N } from './types';
import type { LineSampleContext, RegionContext } from './types';

export function paintPowerRegion(ctx: RegionContext, c: CanvasRenderingContext2D, kind: PowerKind) {
  const { A, B } = ctx;
  if (!A || !B) return;
  const baseSeg = kind === 'ab' ? A : B;
  const expSeg = kind === 'ab' ? B : A;
  const intervals = basePowerIntervals(baseSeg);
  const paths: { x: number; y: number }[][] = [];
  let ok = true;
  for (const { t0, t1, cutSide } of intervals) {
    const b0 = lerp(baseSeg.p0, baseSeg.p1, t0);
    const b1 = lerp(baseSeg.p0, baseSeg.p1, t1);
    if (Math.hypot(b0.re, b0.im) < 1e-12 || Math.hypot(b1.re, b1.im) < 1e-12) {
      ok = false;
      break;
    }
    if (!powerOrientationConsistent(baseSeg, expSeg, t0, t1, cutSide)) {
      ok = false;
      break;
    }
    const path = ctx.sampleBoundaryPath(
      [
        {
          rawAt: (t) => lerp(b0, b1, t),
          valueAt: (base) => branchPower(base, expSeg.p0, cutSide),
        },
        {
          rawAt: (t) => lerp(expSeg.p0, expSeg.p1, t),
          valueAt: (exponent) => branchPower(b1, exponent, cutSide),
        },
        {
          rawAt: (t) => lerp(b1, b0, t),
          valueAt: (base) => branchPower(base, expSeg.p1, cutSide),
        },
        {
          rawAt: (t) => lerp(expSeg.p1, expSeg.p0, t),
          valueAt: (exponent) => branchPower(b0, exponent, cutSide),
        },
      ],
      ctx.tolerance,
    );
    if (!path) {
      ok = false;
      break;
    }
    paths.push(path);
  }
  if (ok) {
    for (const path of paths) {
      if (ctx.addScreenPath(c, path)) c.fill();
    }
    return;
  }
  for (const { t0, t1, cutSide } of intervals) {
    const bStart = lerp(baseSeg.p0, baseSeg.p1, t0);
    const bEnd = lerp(baseSeg.p0, baseSeg.p1, t1);
    ctx.drawAdaptiveRegion(
      c,
      ADAPTIVE_REGION_N,
      (base, exponent) => branchPower(base, exponent, cutSide),
      undefined,
      { p0: bStart, p1: bEnd },
      expSeg,
    );
  }
}

export function powerRegionFitPoints(ctx: LineSampleContext, kind: PowerKind): Complex[] {
  const { A, B } = ctx;
  if (!A || !B) return [];
  const baseSeg = kind === 'ab' ? A : B;
  const expSeg = kind === 'ab' ? B : A;
  const pts: Complex[] = [];
  for (let i = 0; i <= 40; i++) {
    const base = lerp(baseSeg.p0, baseSeg.p1, i / 40);
    for (let j = 0; j <= 40; j++) {
      const exponent = lerp(expSeg.p0, expSeg.p1, j / 40);
      const v = cpow(base, exponent);
      if (v) pts.push(v);
    }
  }
  return pts;
}
