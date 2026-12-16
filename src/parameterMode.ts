import { EXTRA_LINES, SERIES_GROUPS } from './series';
import type { VisibleMap } from './series';

export type ParameterMode = 'curves' | 'both' | 'regions';

export interface ParameterModeOption {
  key: ParameterMode;
  label: string;
  detail: string;
  description: string;
}

export const PARAMETER_MODE_OPTIONS: ParameterModeOption[] = [
  {
    key: 'curves',
    label: 'Curves',
    detail: 'α = β',
    description:
      'Show only curves, evaluating A and B at the same parameter α = β. Use this for a clean 1-D view of the operations.',
  },
  {
    key: 'both',
    label: 'Both',
    detail: '',
    description:
      'Show both pointwise curves (α = β) and the shaded regions obtained by letting α on A and β on B vary independently.',
  },
  {
    key: 'regions',
    label: 'Regions',
    detail: 'α, β independent',
    description:
      'Show only the shaded regions obtained by letting α on A and β on B vary independently.',
  },
];

export function normalizeVisiblePairs(visible: VisibleMap): VisibleMap {
  const next = { ...visible };
  for (const pair of SERIES_GROUPS) {
    const enabled = visible[pair.line.key] || visible[pair.region.key];
    next[pair.line.key] = enabled;
    next[pair.region.key] = enabled;
  }
  return next;
}

export function applyParameterMode(visible: VisibleMap, mode: ParameterMode): VisibleMap {
  const next = { ...visible };
  if (mode === 'curves') {
    for (const pair of SERIES_GROUPS) next[pair.region.key] = false;
  } else if (mode === 'regions') {
    for (const pair of SERIES_GROUPS) next[pair.line.key] = false;
    for (const extra of EXTRA_LINES) next[extra.key] = false;
  }
  return next;
}
