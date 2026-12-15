export type Theme = 'dark' | 'light';

export interface CanvasPalette {
  bg: string;
  grid: string;
  axis: string;
  tick: string;
  a: string;
  b: string;
  markerRing: string;
}

export const THEME_PALETTES: Record<Theme, CanvasPalette> = {
  dark: {
    bg: '#0b0e14',
    grid: 'rgba(148, 163, 196, 0.09)',
    axis: 'rgba(174, 190, 222, 0.36)',
    tick: 'rgba(164, 178, 206, 0.64)',
    a: '#4da3ff',
    b: '#ffb347',
    markerRing: '#ffffff',
  },
  light: {
    bg: '#ffffff',
    grid: 'rgba(30, 50, 85, 0.10)',
    axis: 'rgba(30, 50, 85, 0.40)',
    tick: 'rgba(35, 52, 82, 0.76)',
    a: '#2563eb',
    b: '#d97706',
    markerRing: '#132033',
  },
};
