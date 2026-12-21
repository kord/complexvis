import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { fmtComplex, lerp } from './complex';
import type { Complex, Segment } from './complex';
import { DEFAULT_VISIBLE, PlaneEngine } from './plane';
import type { DrawMode, LayerKey, View, VisibleMap } from './plane';
import { EXTRA_LINES, LINE_SERIES, SERIES_GROUPS } from './series';
import { PARAMETER_MODE_OPTIONS, applyParameterMode, normalizeVisiblePairs } from './parameterMode';
import type { ParameterMode } from './parameterMode';
import { endpointDraftFromSegments, parseEndpointDraft, serializeSegmentsForClipboard } from './endpoints';
import type { EndpointDraft } from './endpoints';
import type { Theme } from './theme';

const STORAGE_KEY = 'complexvis:state:v1';

interface PersistedState {
  A: Segment | null;
  B: Segment | null;
  visible: VisibleMap;
  alpha: number;
  drawMode: DrawMode;
  view: View | null;
  theme: Theme;
  parameterMode: ParameterMode;
}

function parseComplex(value: unknown): Complex | null {
  if (!value || typeof value !== 'object') return null;
  const obj = value as { re?: unknown; im?: unknown };
  if (
    typeof obj.re !== 'number' ||
    typeof obj.im !== 'number' ||
    !Number.isFinite(obj.re) ||
    !Number.isFinite(obj.im)
  ) {
    return null;
  }
  return { re: obj.re, im: obj.im };
}

function parseSegment(value: unknown): Segment | null {
  if (!value || typeof value !== 'object') return null;
  const obj = value as { p0?: unknown; p1?: unknown };
  const p0 = parseComplex(obj.p0);
  const p1 = parseComplex(obj.p1);
  return p0 && p1 ? { p0, p1 } : null;
}

function defaultPersistedState(): PersistedState {
  return {
    A: null,
    B: null,
    visible: { ...DEFAULT_VISIBLE },
    alpha: 0.35,
    drawMode: 'A',
    view: null,
    theme: 'dark',
    parameterMode: 'both',
  };
}

function loadPersistedState(): PersistedState {
  const fallback = defaultPersistedState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') return fallback;
    const obj = data as Record<string, unknown>;
    const visible: VisibleMap = { ...DEFAULT_VISIBLE };
    if (obj.visible && typeof obj.visible === 'object') {
      const stored = obj.visible as Record<string, unknown>;
      for (const key of Object.keys(visible) as LayerKey[]) {
        if (typeof stored[key] === 'boolean') visible[key] = stored[key];
      }
    }
    let alpha = fallback.alpha;
    if (typeof obj.alpha === 'number' && Number.isFinite(obj.alpha)) {
      alpha = Math.min(1, Math.max(0, obj.alpha));
    }
    let drawMode: DrawMode = 'A';
    if (obj.drawMode === null || obj.drawMode === 'A' || obj.drawMode === 'B') {
      drawMode = obj.drawMode;
    }
    let view: View | null = null;
    if (obj.view && typeof obj.view === 'object') {
      const v = obj.view as { cx?: unknown; cy?: unknown; scale?: unknown };
      if (
        typeof v.cx === 'number' &&
        Number.isFinite(v.cx) &&
        typeof v.cy === 'number' &&
        Number.isFinite(v.cy) &&
        typeof v.scale === 'number' &&
        Number.isFinite(v.scale) &&
        v.scale > 0
      ) {
        view = { cx: v.cx, cy: v.cy, scale: Math.max(0.03, Math.min(4000, v.scale)) };
      }
    }
    const theme: Theme = obj.theme === 'light' ? 'light' : 'dark';
    const parameterMode: ParameterMode =
      obj.parameterMode === 'curves' || obj.parameterMode === 'regions' || obj.parameterMode === 'both'
        ? obj.parameterMode
        : 'both';
    return {
      A: parseSegment(obj.A),
      B: parseSegment(obj.B),
      visible: normalizeVisiblePairs(visible),
      alpha,
      drawMode,
      view,
      theme,
      parameterMode,
    };
  } catch {
    return fallback;
  }
}

const INITIAL_STATE = loadPersistedState();

interface LayerDef {
  key: LayerKey;
  label: string;
  swatch: string;
  description: string;
}

const SEGMENT_LAYERS: LayerDef[] = [
  {
    key: 'lineA',
    label: 'Segment A(α)',
    swatch: 'a',
    description: 'Line segment A(α) from A(0) to A(1). Drag its endpoints or the whole segment to adjust it.',
  },
  {
    key: 'lineB',
    label: 'Segment B(α)',
    swatch: 'b',
    description: 'Line segment B(α) from B(0) to B(1). Drag its endpoints or the whole segment to adjust it.',
  },
];

interface ChipDef {
  key: string;
  name: string;
  className: string;
  layers: LayerKey[];
}

const CHIPS: ChipDef[] = [
  { key: 'lineA', name: 'A(α)', className: 'chip-a', layers: ['lineA'] },
  { key: 'lineB', name: 'B(α)', className: 'chip-b', layers: ['lineB'] },
  ...LINE_SERIES.map((series) => ({
    key: series.key,
    name: series.chipName,
    className: series.chipClass,
    layers: series.regionKey ? [series.key, series.regionKey] : [series.key],
  })),
];

interface Segments {
  A: Segment | null;
  B: Segment | null;
}

interface EndpointRowDef {
  point: string;
  reKey: keyof EndpointDraft;
  imKey: keyof EndpointDraft;
}

const ENDPOINT_SECTIONS: { title: string; swatch: string; rows: EndpointRowDef[] }[] = [
  {
    title: 'Segment A',
    swatch: 'a',
    rows: [
      { point: 'A(0)', reKey: 'a0Re', imKey: 'a0Im' },
      { point: 'A(1)', reKey: 'a1Re', imKey: 'a1Im' },
    ],
  },
  {
    title: 'Segment B',
    swatch: 'b',
    rows: [
      { point: 'B(0)', reKey: 'b0Re', imKey: 'b0Im' },
      { point: 'B(1)', reKey: 'b1Re', imKey: 'b1Im' },
    ],
  },
];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  if (target.tagName === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return type !== 'range' && type !== 'checkbox' && type !== 'button';
  }
  return false;
}

function getHint(A: Segment | null, B: Segment | null, drawMode: DrawMode): string {
  if (drawMode === 'A') {
    return `Drag on the plane to ${A ? 'redraw' : 'draw'} segment A. Press Esc to cancel.`;
  }
  if (drawMode === 'B') {
    return `Drag on the plane to ${B ? 'redraw' : 'draw'} segment B. Press Esc to cancel.`;
  }
  if (!A && !B) return 'Drag on the plane to draw segment A.';
  if (!A) return 'Drag on the plane to draw segment A, or drag segment B to adjust it.';
  if (!B) return 'Drag on the plane to draw segment B, or drag segment A to adjust it.';
  return 'Drag segments or endpoints to adjust them. Drag empty space to pan, scroll to zoom.';
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PlaneEngine | null>(null);
  const [visible, setVisible] = useState<VisibleMap>(() => ({ ...INITIAL_STATE.visible }));
  const [drawMode, setDrawMode] = useState<DrawMode>(INITIAL_STATE.drawMode);
  const [alpha, setAlpha] = useState(INITIAL_STATE.alpha);
  const [theme, setTheme] = useState<Theme>(INITIAL_STATE.theme);
  const [parameterMode, setParameterMode] = useState<ParameterMode>(INITIAL_STATE.parameterMode);
  const [playing, setPlaying] = useState(false);
  const [segments, setSegments] = useState<Segments>({ A: INITIAL_STATE.A, B: INITIAL_STATE.B });
  const [endpointOpen, setEndpointOpen] = useState(false);
  const [endpointDraft, setEndpointDraft] = useState<EndpointDraft>(() =>
    endpointDraftFromSegments(INITIAL_STATE.A, INITIAL_STATE.B),
  );
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const [endpointCopyState, setEndpointCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [tooltip, setTooltip] = useState<{ text: string; left: number; top: number; below: boolean } | null>(null);
  const endpointMenuRef = useRef<HTMLDivElement>(null);
  const endpointCopyTimerRef = useRef<number | null>(null);
  const alphaRef = useRef(alpha);
  const dirRef = useRef(1);
  const visibleRef = useRef(visible);
  const themeRef = useRef(theme);
  const parameterModeRef = useRef(parameterMode);
  const drawModeRef = useRef(drawMode);
  const segmentsRef = useRef(segments);
  const initialViewRef = useRef<View | null>(INITIAL_STATE.view);
  const persistTimerRef = useRef<number | null>(null);

  const persistNow = useCallback(() => {
    const engine = engineRef.current;
    const state: PersistedState = {
      A: segmentsRef.current.A,
      B: segmentsRef.current.B,
      visible: visibleRef.current,
      alpha: alphaRef.current,
      drawMode: drawModeRef.current,
      view: engine ? engine.getView() : initialViewRef.current,
      theme: themeRef.current,
      parameterMode: parameterModeRef.current,
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current !== null) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null;
      persistNow();
    }, 150);
  }, [persistNow]);

  const { A, B } = segments;
  const ready = !!(A && B);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new PlaneEngine(canvas, {
      onSegmentsChange: (nextA, nextB) => {
        setSegments({ A: nextA, B: nextB });
        if (!nextA || !nextB) setPlaying(false);
      },
      onDrawModeChange: (mode) => setDrawMode(mode),
      onPause: () => setPlaying(false),
      onViewChange: schedulePersist,
    });
    engineRef.current = engine;
    engine.setVisible(applyParameterMode(visibleRef.current, parameterModeRef.current));
    engine.setDrawMode(drawModeRef.current);
    engine.setAlpha(alphaRef.current);
    engine.setTheme(themeRef.current);
    engine.setSegments(segmentsRef.current.A, segmentsRef.current.B);
    if (initialViewRef.current) engine.setView(initialViewRef.current);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    visibleRef.current = visible;
    segmentsRef.current = segments;
    drawModeRef.current = drawMode;
    alphaRef.current = alpha;
    themeRef.current = theme;
    parameterModeRef.current = parameterMode;
  }, [segments, visible, alpha, drawMode, theme, parameterMode]);

  useEffect(() => {
    schedulePersist();
  }, [segments, visible, alpha, drawMode, theme, parameterMode, schedulePersist]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    engineRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    const flush = () => {
      if (persistTimerRef.current !== null) {
        window.clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      persistNow();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [persistNow]);

  const renderedVisible = useMemo(() => applyParameterMode(visible, parameterMode), [visible, parameterMode]);

  useEffect(() => {
    engineRef.current?.setVisible(renderedVisible);
  }, [renderedVisible]);

  useEffect(() => {
    engineRef.current?.setDrawMode(drawMode);
  }, [drawMode]);

  useEffect(() => {
    engineRef.current?.setAlpha(alpha);
  }, [alpha]);

  useEffect(() => {
    const onShow = (e: Event) => {
      const raw = e.target;
      if (!(raw instanceof Element)) return;
      const target = raw.closest<HTMLElement>('[data-tooltip]');
      const text = target?.dataset.tooltip;
      if (!target || !text) return;
      const rect = target.getBoundingClientRect();
      const half = 148;
      const left = Math.max(half + 8, Math.min(rect.left + rect.width / 2, window.innerWidth - half - 8));
      const below = rect.top < 120;
      setTooltip({ text, left, top: below ? rect.bottom + 8 : rect.top - 8, below });
    };
    const onHide = (e: Event) => {
      const raw = e.target;
      if (!(raw instanceof Element)) return;
      const from = raw.closest<HTMLElement>('[data-tooltip]');
      if (!from) return;
      const rel = (e as { relatedTarget?: EventTarget | null }).relatedTarget;
      if (rel instanceof Element && rel.closest('[data-tooltip]') === from) return;
      setTooltip(null);
    };
    document.addEventListener('mouseover', onShow);
    document.addEventListener('mouseout', onHide);
    document.addEventListener('focusin', onShow);
    document.addEventListener('focusout', onHide);
    return () => {
      document.removeEventListener('mouseover', onShow);
      document.removeEventListener('mouseout', onHide);
      document.removeEventListener('focusin', onShow);
      document.removeEventListener('focusout', onHide);
    };
  }, []);

  useEffect(() => {
    if (!playing || !A || !B) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let next = alphaRef.current + (dt / 2.4) * dirRef.current;
      if (next >= 1) {
        next = 1;
        dirRef.current = -1;
      } else if (next <= 0) {
        next = 0;
        dirRef.current = 1;
      }
      alphaRef.current = next;
      setAlpha(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, A, B]);

  const readoutValues = useMemo(() => {
    const out: Record<string, Complex | null> = {};
    const a = A ? lerp(A.p0, A.p1, alpha) : null;
    const b = B ? lerp(B.p0, B.p1, alpha) : null;
    if (a) {
      out.lineA = a;
      for (const series of LINE_SERIES) {
        out[series.key] =
          A && series.evaluateAt ? series.evaluateAt(A, B, alpha) : series.evaluate(a, b);
      }
    }
    if (b) out.lineB = b;
    return out;
  }, [A, B, alpha]);
  const hint = getHint(A, B, drawMode);

  const toggleLayer = (key: LayerKey) => {
    setVisible((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePair = (lineKey: LayerKey, regionKey: LayerKey) => {
    setVisible((prev) => {
      const show = !(prev[lineKey] && prev[regionKey]);
      return { ...prev, [lineKey]: show, [regionKey]: show };
    });
  };

  const toggleChip = (layers: LayerKey[]) => {
    if (layers.length === 1) {
      toggleLayer(layers[0]);
      return;
    }
    setVisible((prev) => {
      const show = !layers.every((key) => prev[key]);
      const next = { ...prev };
      for (const key of layers) next[key] = show;
      return next;
    });
  };

  const handleDrawClick = (target: 'A' | 'B') => {
    setPlaying(false);
    setVisible((prev) => ({ ...prev, [target === 'A' ? 'lineA' : 'lineB']: true }));
    setDrawMode((mode) => (mode === target ? null : target));
  };

  const handleClear = () => {
    setPlaying(false);
    alphaRef.current = 0.35;
    setAlpha(0.35);
    engineRef.current?.clear();
  };

  const handleAlphaChange = (value: number) => {
    setPlaying(false);
    const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
    alphaRef.current = v;
    setAlpha(v);
  };

  const handlePlayClick = useCallback(() => {
    if (!ready) return;
    if (playing) {
      setPlaying(false);
    } else {
      dirRef.current = 1;
      setPlaying(true);
    }
  }, [ready, playing]);

  const toggleEndpointPanel = () => {
    setTooltip(null);
    if (endpointOpen) {
      setEndpointOpen(false);
      setEndpointError(null);
      setEndpointCopyState('idle');
      return;
    }
    setEndpointDraft(endpointDraftFromSegments(segmentsRef.current.A, segmentsRef.current.B));
    setEndpointError(null);
    setEndpointCopyState('idle');
    setEndpointOpen(true);
  };

  const handleCopySegments = async () => {
    const text = serializeSegmentsForClipboard(segmentsRef.current.A, segmentsRef.current.B);
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.left = '-9999px';
        area.style.top = '0';
        document.body.appendChild(area);
        area.select();
        copied = document.execCommand('copy');
        document.body.removeChild(area);
      } catch {
        copied = false;
      }
    }
    setEndpointCopyState(copied ? 'copied' : 'failed');
    if (endpointCopyTimerRef.current !== null) window.clearTimeout(endpointCopyTimerRef.current);
    endpointCopyTimerRef.current = window.setTimeout(() => {
      endpointCopyTimerRef.current = null;
      setEndpointCopyState('idle');
    }, 1600);
  };

  const updateEndpointDraft = (key: keyof EndpointDraft, value: string) => {
    setEndpointDraft((prev) => ({ ...prev, [key]: value }));
    setEndpointError(null);
  };

  const handleEndpointSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseEndpointDraft(endpointDraft);
    if (!parsed) {
      setEndpointError('Enter finite numbers for every endpoint coordinate.');
      return;
    }
    setPlaying(false);
    engineRef.current?.setSegments(parsed.A, parsed.B);
    setSegments({ A: parsed.A, B: parsed.B });
    segmentsRef.current = { A: parsed.A, B: parsed.B };
    setEndpointError(null);
    setEndpointOpen(false);
  };

  const toggleTheme = () => {
    setTooltip(null);
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleParameterModeChange = (mode: ParameterMode) => {
    setTooltip(null);
    setParameterMode(mode);
  };

  useEffect(
    () => () => {
      if (endpointCopyTimerRef.current !== null) window.clearTimeout(endpointCopyTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!endpointOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const menu = endpointMenuRef.current;
      if (menu && !menu.contains(event.target as Node)) {
        setEndpointOpen(false);
        setEndpointError(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [endpointOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        if (endpointOpen) {
          setEndpointOpen(false);
          setEndpointError(null);
        }
        return;
      }
      if (event.defaultPrevented || event.repeat || isEditableTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === 'f') {
        event.preventDefault();
        engineRef.current?.fitView();
        return;
      }
      if (key === 'r') {
        event.preventDefault();
        engineRef.current?.resetViewToSegments();
        return;
      }
      if (key === 'p') {
        event.preventDefault();
        handlePlayClick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [endpointOpen, handlePlayClick]);

  const activeChips =
    parameterMode === 'regions'
      ? CHIPS.filter((chip) => chip.key === 'lineA' || chip.key === 'lineB' || chip.layers.length > 1)
      : CHIPS;

  return (
    <div className="app">
      <header className="top">
        <button
          type="button"
          className="theme-toggle"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-pressed={theme === 'light'}
          data-tooltip={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <circle cx="12" cy="12" r="4.2" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6" />
              </g>
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M20.1 14.6A8.4 8.4 0 0 1 9.4 3.9a8.5 8.5 0 1 0 10.7 10.7Z"
                fill="currentColor"
              />
            </svg>
          )}
          <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
        <h1>Visualizing Simple Operations on the Complex Plane</h1>
        <p className="sub">
          Explore complex operations on two segments, A(α) and B(α). Use <strong>Parameters</strong> to show pointwise
          curves (α = β), independent-parameter regions (α, β), or both.
        </p>
        <p id="hint" className="hint" role="status" aria-live="polite">
          {hint}
        </p>
      </header>

      <div className="layers" aria-label="Display">
        <div className="layer-group legend-title-row">
          <span className="group-label">Display</span>
          {SEGMENT_LAYERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className="layer-toggle"
              data-layer={item.key}
              data-tooltip={item.description}
              aria-pressed={visible[item.key]}
              onClick={() => toggleLayer(item.key)}
            >
              <i className={`swatch ${item.swatch}`}></i>
              {item.label}
            </button>
          ))}
        </div>
        <div className="layer-group legend-title-row">
          <span className="group-label">Parameters</span>
          <div className="mode-seg" role="group" aria-label="Parameter mode">
            {PARAMETER_MODE_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`mode-btn${parameterMode === option.key ? ' active' : ''}`}
                aria-pressed={parameterMode === option.key}
                data-tooltip={option.description}
                onClick={() => handleParameterModeChange(option.key)}
              >
                {option.label}
                {option.detail ? <span className="mode-detail">{option.detail}</span> : null}
              </button>
            ))}
          </div>
        </div>
        {parameterMode !== 'regions' ? (
          <div className="layer-group legend-title-row">
            <span className="group-label">Extras</span>
            {EXTRA_LINES.map((item) => (
              <button
                key={item.key}
                type="button"
                className="layer-toggle"
                data-layer={item.key}
                data-tooltip={item.description}
                aria-pressed={visible[item.key]}
                onClick={() => toggleLayer(item.key)}
              >
                <i className={`swatch ${item.swatch}`}></i>
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="series-grid">
          {SERIES_GROUPS.map((pair) => {
            const enabled = visible[pair.line.key];
            const swatch = parameterMode === 'curves' ? pair.line.swatch : pair.region.swatch;
            const target =
              parameterMode === 'curves' ? 'curve' : parameterMode === 'regions' ? 'region' : 'curve and region';
            return (
              <button
                key={pair.label}
                type="button"
                className="group-toggle series-toggle"
                role="checkbox"
                aria-checked={enabled}
                data-tooltip={`${pair.description} Click to show or hide the ${target}.`}
                onClick={() => togglePair(pair.line.key, pair.region.key)}
              >
                <span className="check-box" aria-hidden="true"></span>
                <i className={`swatch ${swatch}`}></i>
                {pair.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="stage" id="stage">
        <canvas
          ref={canvasRef}
          id="plane"
          aria-label="Complex plane with two interactive line segments and plots of their sum, product, and powers"
        ></canvas>
      </div>

      <div className="panel">
        <div className="row toolbar">
          <div className="btn-group">
            <button
              id="drawA"
              className={`btn btn-a${drawMode === 'A' ? ' active' : ''}`}
              type="button"
              aria-pressed={drawMode === 'A'}
              onClick={() => handleDrawClick('A')}
            >
              <span className="btn-dot a"></span>Draw A
            </button>
            <button
              id="drawB"
              className={`btn btn-b${drawMode === 'B' ? ' active' : ''}`}
              type="button"
              aria-pressed={drawMode === 'B'}
              onClick={() => handleDrawClick('B')}
            >
              <span className="btn-dot b"></span>Draw B
            </button>
          </div>
          <div className="btn-group">
            <div className="endpoint-menu" ref={endpointMenuRef}>
              <button
                id="endpoints"
                className="btn"
                type="button"
                aria-expanded={endpointOpen}
                aria-controls="endpoint-panel"
                data-tooltip="Set the endpoints of A and B numerically"
                onClick={toggleEndpointPanel}
              >
                Endpoints
                <span className={`chevron${endpointOpen ? ' open' : ''}`} aria-hidden="true">
                  ▾
                </span>
              </button>
              {endpointOpen ? (
                <div className="endpoint-dropdown" id="endpoint-panel">
                  <form className="endpoint-form" onSubmit={handleEndpointSubmit}>
                    {ENDPOINT_SECTIONS.map((section) => (
                      <div className="endpoint-section" key={section.title}>
                        <div className="endpoint-section-title">
                          <i className={`swatch ${section.swatch}`}></i>
                          {section.title}
                        </div>
                        {section.rows.map((row) => (
                          <div className="endpoint-row" key={row.point}>
                            <span className="endpoint-point">{row.point}</span>
                            <label className="endpoint-field">
                              <span>Re</span>
                              <input
                                type="number"
                                step="any"
                                value={endpointDraft[row.reKey]}
                                aria-label={`${row.point} real part`}
                                onChange={(e) => updateEndpointDraft(row.reKey, e.target.value)}
                              />
                            </label>
                            <label className="endpoint-field">
                              <span>Im</span>
                              <input
                                type="number"
                                step="any"
                                value={endpointDraft[row.imKey]}
                                aria-label={`${row.point} imaginary part`}
                                onChange={(e) => updateEndpointDraft(row.imKey, e.target.value)}
                              />
                            </label>
                          </div>
                        ))}
                      </div>
                    ))}
                    {endpointError ? (
                      <p className="endpoint-error" role="alert">
                        {endpointError}
                      </p>
                    ) : null}
                    <div className="endpoint-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={!A && !B}
                        data-tooltip="Copy exact A and B endpoint values as JSON for a bug report"
                        onClick={handleCopySegments}
                      >
                        {endpointCopyState === 'copied'
                          ? 'Copied!'
                          : endpointCopyState === 'failed'
                            ? 'Copy failed'
                            : 'Copy A/B values'}
                      </button>
                      <div className="endpoint-action-buttons">
                        <button type="submit" className="btn btn-primary">
                          Apply
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            setEndpointOpen(false);
                            setEndpointError(null);
                            setEndpointCopyState('idle');
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </form>
                </div>
              ) : null}
            </div>
            <button
              id="fit"
              className="btn"
              type="button"
              data-tooltip="Fit view to visible series (F)"
              onClick={() => engineRef.current?.fitView()}
            >
              Fit view
            </button>
            <button id="clear" className="btn btn-ghost" type="button" onClick={handleClear}>
              Clear
            </button>
          </div>
        </div>

        <div className="row alpha-row">
          <label className="alpha-label" htmlFor="alpha">
            α
          </label>
          <input
            id="alpha"
            type="range"
            min="0"
            max="1"
            step="0.001"
            value={alpha}
            disabled={!ready}
            onChange={(e) => handleAlphaChange(parseFloat(e.target.value))}
          />
          <output id="alphaOut" className="mono alpha-value" htmlFor="alpha">
            {alpha.toFixed(3)}
          </output>
          <button
            id="animate"
            className={`btn btn-ghost${playing ? ' active' : ''}`}
            type="button"
            aria-pressed={playing}
            disabled={!ready}
            data-tooltip="Play or pause α (P)"
            onClick={handlePlayClick}
          >
            {playing ? 'Pause α' : 'Play α'}
          </button>
        </div>

        <div className="readouts">
          {activeChips.map((chip) => {
            const val = readoutValues[chip.key] ?? null;
            const text = val ? fmtComplex(val) : '—';
            const allShown = chip.layers.every((key) => visible[key]);
            const anyShown = chip.layers.some((key) => visible[key]);
            const pressed = allShown ? true : !anyShown ? false : 'mixed';
            const isSegment = chip.key === 'lineA' || chip.key === 'lineB';
            const isPair = chip.layers.length > 1;
            const target = isSegment
              ? 'segment'
              : isPair
                ? parameterMode === 'curves'
                  ? 'curve'
                  : parameterMode === 'regions'
                    ? 'region'
                    : 'line and region'
                : 'curve';
            const stateText = allShown
              ? `${target} shown on the plot`
              : anyShown
                ? `${target} partially shown`
                : `${target} hidden from the plot`;
            const clickNoun = target === 'line and region' ? 'both' : `the ${target}`;
            return (
              <button
                type="button"
                className={`chip chip-toggle ${chip.className}`}
                key={chip.key}
                aria-pressed={pressed}
                data-tooltip={`${chip.name}: ${stateText}. Click to show or hide ${clickNoun}.`}
                onClick={() => toggleChip(chip.layers)}
              >
                <span className="chip-head">
                  <span className="chip-name">{chip.name}</span>
                  <span className="chip-state" aria-hidden="true"></span>
                </span>
                <span className="chip-val mono">{text}</span>
              </button>
            );
          })}
        </div>
      </div>

      <footer className="foot">
        Ringed dots mark the current α · Check an operation or click a readout chip to toggle it · Hover a series for
        its description · Drag segments or endpoints to adjust them · Drag empty space to pan · Scroll to zoom ·{' '}
        <kbd>F</kbd> fit view · <kbd>R</kbd> fit A/B · <kbd>P</kbd> play α · <kbd>Esc</kbd> cancels a draw tool.
      </footer>
      {tooltip ? (
        <div
          className={`hover-tooltip${tooltip.below ? ' below' : ''}`}
          role="tooltip"
          style={{ left: tooltip.left, top: tooltip.top }}
        >
          {tooltip.text}
        </div>
      ) : null}
    </div>
  );
}
