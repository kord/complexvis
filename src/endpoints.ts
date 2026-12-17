import type { Segment } from './complex';

export interface EndpointDraft {
  a0Re: string;
  a0Im: string;
  a1Re: string;
  a1Im: string;
  b0Re: string;
  b0Im: string;
  b1Re: string;
  b1Im: string;
}

const ZERO = { re: 0, im: 0 };

export function formatEndpointNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1e6) / 1e6;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

export function endpointDraftFromSegments(A: Segment | null, B: Segment | null): EndpointDraft {
  const a0 = A?.p0 ?? ZERO;
  const a1 = A?.p1 ?? ZERO;
  const b0 = B?.p0 ?? ZERO;
  const b1 = B?.p1 ?? ZERO;
  return {
    a0Re: formatEndpointNumber(a0.re),
    a0Im: formatEndpointNumber(a0.im),
    a1Re: formatEndpointNumber(a1.re),
    a1Im: formatEndpointNumber(a1.im),
    b0Re: formatEndpointNumber(b0.re),
    b0Im: formatEndpointNumber(b0.im),
    b1Re: formatEndpointNumber(b1.re),
    b1Im: formatEndpointNumber(b1.im),
  };
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function parseEndpointDraft(draft: EndpointDraft): { A: Segment; B: Segment } | null {
  const keys: (keyof EndpointDraft)[] = [
    'a0Re',
    'a0Im',
    'a1Re',
    'a1Im',
    'b0Re',
    'b0Im',
    'b1Re',
    'b1Im',
  ];
  const values: number[] = [];
  for (const key of keys) {
    const value = parseNumber(draft[key]);
    if (value === null) return null;
    values.push(value);
  }
  return {
    A: {
      p0: { re: values[0], im: values[1] },
      p1: { re: values[2], im: values[3] },
    },
    B: {
      p0: { re: values[4], im: values[5] },
      p1: { re: values[6], im: values[7] },
    },
  };
}

export function serializeSegmentsForClipboard(A: Segment | null, B: Segment | null): string {
  const copySegment = (segment: Segment | null) =>
    segment
      ? {
          p0: { re: segment.p0.re, im: segment.p0.im },
          p1: { re: segment.p1.re, im: segment.p1.im },
        }
      : null;
  return JSON.stringify({ A: copySegment(A), B: copySegment(B) }, null, 2);
}
