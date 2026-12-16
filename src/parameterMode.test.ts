import { describe, expect, it } from 'vitest';
import { DEFAULT_VISIBLE, LINE_SERIES, SERIES_GROUPS } from './series';
import { applyParameterMode, normalizeVisiblePairs } from './parameterMode';
import type { VisibleMap } from './series';

const allVisible: VisibleMap = {
  ...DEFAULT_VISIBLE,
  ...Object.fromEntries(Object.keys(DEFAULT_VISIBLE).map((key) => [key, true])),
} as VisibleMap;

describe('parameter display modes', () => {
  it('shows only curves in curves mode while keeping segments and extras', () => {
    const rendered = applyParameterMode(allVisible, 'curves');
    expect(rendered.lineA).toBe(true);
    expect(rendered.lineB).toBe(true);
    for (const series of LINE_SERIES) expect(rendered[series.key]).toBe(true);
    for (const pair of SERIES_GROUPS) expect(rendered[pair.region.key]).toBe(false);
  });

  it('shows only regions in regions mode while keeping segments', () => {
    const rendered = applyParameterMode(allVisible, 'regions');
    expect(rendered.lineA).toBe(true);
    expect(rendered.lineB).toBe(true);
    for (const pair of SERIES_GROUPS) {
      expect(rendered[pair.line.key]).toBe(false);
      expect(rendered[pair.region.key]).toBe(true);
    }
    expect(rendered.lineRecip).toBe(false);
  });

  it('preserves all canonical visibility in both mode', () => {
    expect(applyParameterMode(allVisible, 'both')).toEqual(allVisible);
  });

  it('normalizes legacy mixed line/region pairs to a shared visibility', () => {
    const mixed: VisibleMap = {
      ...DEFAULT_VISIBLE,
      lineSum: true,
      regSum: false,
      lineProd: false,
      regProd: true,
    };
    const normalized = normalizeVisiblePairs(mixed);
    expect(normalized.lineSum).toBe(true);
    expect(normalized.regSum).toBe(true);
    expect(normalized.lineProd).toBe(true);
    expect(normalized.regProd).toBe(true);
    expect(normalized.lineDiff).toBe(false);
    expect(normalized.regDiff).toBe(false);
  });
});
