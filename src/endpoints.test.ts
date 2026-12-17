import { describe, expect, it } from 'vitest';
import {
  endpointDraftFromSegments,
  formatEndpointNumber,
  parseEndpointDraft,
  serializeSegmentsForClipboard,
} from './endpoints';

describe('endpoint numeric editing', () => {
  it('formats values without floating point noise', () => {
    expect(formatEndpointNumber(-0)).toBe('0');
    expect(formatEndpointNumber(1.23456789)).toBe('1.234568');
    expect(formatEndpointNumber(-2.5)).toBe('-2.5');
  });

  it('round-trips segment endpoints through a draft', () => {
    const A = { p0: { re: -1.25, im: 0.5 }, p1: { re: 2, im: -3.75 } };
    const B = { p0: { re: 0.125, im: 4 }, p1: { re: -5.5, im: -0.25 } };
    const parsed = parseEndpointDraft(endpointDraftFromSegments(A, B));
    expect(parsed).toEqual({ A, B });
  });

  it('rejects incomplete or non-finite input', () => {
    const draft = endpointDraftFromSegments(null, null);
    expect(parseEndpointDraft(draft)).toEqual({
      A: { p0: { re: 0, im: 0 }, p1: { re: 0, im: 0 } },
      B: { p0: { re: 0, im: 0 }, p1: { re: 0, im: 0 } },
    });
    expect(parseEndpointDraft({ ...draft, a0Re: '' })).toBeNull();
    expect(parseEndpointDraft({ ...draft, a0Im: 'abc' })).toBeNull();
    expect(parseEndpointDraft({ ...draft, b1Im: 'Infinity' })).toBeNull();
  });

  it('serializes A and B endpoint values for copying', () => {
    const A = { p0: { re: -1.25, im: 0.5 }, p1: { re: 2, im: -3.75 } };
    const B = { p0: { re: 0.125, im: 4 }, p1: { re: -5.5, im: -0.25 } };
    expect(JSON.parse(serializeSegmentsForClipboard(A, B))).toEqual({ A, B });
    expect(JSON.parse(serializeSegmentsForClipboard(null, B))).toEqual({ A: null, B });
  });
});
