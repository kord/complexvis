import { useEffect, useMemo, useRef, useState } from 'react';
import { add, cexp, clog, cpow, div, fmtComplex, lerp, mul, sub } from './complex';
import type { Complex, Segment } from './complex';
import { DEFAULT_VISIBLE, PlaneEngine } from './plane';
import type { DrawMode, LayerKey, VisibleMap } from './plane';

interface LayerDef {
  key: LayerKey;
  label: string;
  swatch: string;
}

const SEGMENT_LAYERS: LayerDef[] = [
  { key: 'lineA', label: 'Segment A(α)', swatch: 'a' },
  { key: 'lineB', label: 'Segment B(α)', swatch: 'b' },
];

interface LayerPair {
  label: string;
  line: LayerDef;
  region: LayerDef;
}

const LAYER_PAIRS: LayerPair[] = [
  {
    label: 'Sum',
    line: { key: 'lineSum', label: 'Sum line A(α) + B(α)', swatch: 'sum' },
    region: { key: 'regSum', label: 'Sum region A(α) + B(β)', swatch: 'block sum' },
  },
  {
    label: 'Product',
    line: { key: 'lineProd', label: 'Product line A(α) · B(α)', swatch: 'prod' },
    region: { key: 'regProd', label: 'Product region A(α) · B(β)', swatch: 'block prod' },
  },
  {
    label: 'Difference',
    line: { key: 'lineDiff', label: 'Difference line A(α) − B(α)', swatch: 'diff' },
    region: { key: 'regDiff', label: 'Difference region A(α) − B(β)', swatch: 'block diff' },
  },
  {
    label: 'Quotient',
    line: { key: 'lineQuot', label: 'Quotient line A(α) / B(α)', swatch: 'quot' },
    region: { key: 'regQuot', label: 'Quotient region A(α) / B(β)', swatch: 'block quot' },
  },
  {
    label: 'Power A^B',
    line: { key: 'linePowAB', label: 'Power line A(α)^B(α)', swatch: 'pow-ab' },
    region: { key: 'regPowAB', label: 'Power region A(α)^B(β)', swatch: 'block pow-ab' },
  },
  {
    label: 'Power B^A',
    line: { key: 'linePowBA', label: 'Power line B(α)^A(α)', swatch: 'pow-ba' },
    region: { key: 'regPowBA', label: 'Power region B(β)^A(α)', swatch: 'block pow-ba' },
  },
  {
    label: 'Exp',
    line: { key: 'lineExp', label: 'Exponential line exp(A(α) + B(α))', swatch: 'exp' },
    region: { key: 'regExp', label: 'Exponential region exp(A(α) + B(β))', swatch: 'block exp' },
  },
  {
    label: 'Log',
    line: { key: 'lineLog', label: 'Log line Log(A(α) · B(α))', swatch: 'log' },
    region: { key: 'regLog', label: 'Log region Log(A(α) · B(β))', swatch: 'block log' },
  },
];

type ReadoutKey = 'a' | 'b' | 'sum' | 'prod' | 'diff' | 'quot' | 'powAB' | 'powBA' | 'exp' | 'log';

const CHIPS: { key: ReadoutKey; name: string; className: string }[] = [
  { key: 'a', name: 'A(α)', className: 'chip-a' },
  { key: 'b', name: 'B(α)', className: 'chip-b' },
  { key: 'sum', name: 'A(α) + B(α)', className: 'chip-sum' },
  { key: 'prod', name: 'A(α) · B(α)', className: 'chip-prod' },
  { key: 'diff', name: 'A(α) − B(α)', className: 'chip-diff' },
  { key: 'quot', name: 'A(α) / B(α)', className: 'chip-quot' },
  { key: 'powAB', name: 'A(α)^B(α)', className: 'chip-pow-ab' },
  { key: 'powBA', name: 'B(α)^A(α)', className: 'chip-pow-ba' },
  { key: 'exp', name: 'exp(A(α) + B(α))', className: 'chip-exp' },
  { key: 'log', name: 'Log(A(α) · B(α))', className: 'chip-log' },
];

interface Segments {
  A: Segment | null;
  B: Segment | null;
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
  return 'Drag endpoints or whole segments to adjust. Use Draw A / Draw B to redraw.';
}

function computeReadouts(A: Segment, B: Segment, alpha: number): Record<ReadoutKey, Complex | null> {
  const a = lerp(A.p0, A.p1, alpha);
  const b = lerp(B.p0, B.p1, alpha);
  return {
    a,
    b,
    sum: add(a, b),
    prod: mul(a, b),
    diff: sub(a, b),
    quot: div(a, b),
    powAB: cpow(a, b),
    powBA: cpow(b, a),
    exp: cexp(add(a, b)),
    log: clog(mul(a, b)),
  };
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<PlaneEngine | null>(null);
  const [visible, setVisible] = useState<VisibleMap>({ ...DEFAULT_VISIBLE });
  const [drawMode, setDrawMode] = useState<DrawMode>('A');
  const [alpha, setAlpha] = useState(0.35);
  const [playing, setPlaying] = useState(false);
  const [segments, setSegments] = useState<Segments>({ A: null, B: null });
  const alphaRef = useRef(alpha);
  const dirRef = useRef(1);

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
    });
    engineRef.current = engine;
    engine.setVisible(visible);
    engine.setDrawMode(drawMode);
    engine.setAlpha(alpha);
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    engineRef.current?.setVisible(visible);
  }, [visible]);

  useEffect(() => {
    engineRef.current?.setDrawMode(drawMode);
  }, [drawMode]);

  useEffect(() => {
    engineRef.current?.setAlpha(alpha);
  }, [alpha]);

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

  const readouts = useMemo(() => (A && B ? computeReadouts(A, B, alpha) : null), [A, B, alpha]);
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

  const handlePlayClick = () => {
    if (!ready) return;
    if (playing) {
      setPlaying(false);
    } else {
      dirRef.current = 1;
      alphaRef.current = alpha;
      setPlaying(true);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <h1>Sum, Product, Quotient, Powers, Exp &amp; Log of Two Complex Segments</h1>
        <p className="sub">
          Pair corresponding points A(α) and B(α) as α runs from 0 to 1. Shaded regions show each combination when α
          (on A) and β (on B) vary independently: A ± B, A·B, A / B, A^B, B^A, exp(A + B), and Log(A·B).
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
              aria-pressed={visible[item.key]}
              onClick={() => toggleLayer(item.key)}
            >
              <i className={`swatch ${item.swatch}`}></i>
              {item.label}
            </button>
          ))}
        </div>
        <div className="legend-grid">
          {LAYER_PAIRS.map((pair) => {
            const lineOn = visible[pair.line.key];
            const regionOn = visible[pair.region.key];
            const checked = lineOn && regionOn ? true : !lineOn && !regionOn ? false : 'mixed';
            return (
              <div className="layer-group pair-group" key={pair.label}>
                <button
                  type="button"
                  className="group-toggle"
                  role="checkbox"
                  aria-checked={checked}
                  title={`Show or hide the ${pair.label} line and region together`}
                  onClick={() => togglePair(pair.line.key, pair.region.key)}
                >
                  <span className="check-box" aria-hidden="true"></span>
                  {pair.label}
                </button>
                {[pair.line, pair.region].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="layer-toggle"
                    data-layer={item.key}
                    aria-pressed={visible[item.key]}
                    aria-label={item.label}
                    title={item.label}
                    onClick={() => toggleLayer(item.key)}
                  >
                    <i className={`swatch ${item.swatch}`}></i>
                    {item.key.startsWith('line') ? 'Line' : 'Region'}
                  </button>
                ))}
              </div>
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
            <button id="fit" className="btn" type="button" onClick={() => engineRef.current?.fitView()}>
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
            onClick={handlePlayClick}
          >
            {playing ? 'Pause α' : 'Play α'}
          </button>
        </div>

        <div className="readouts">
          {CHIPS.map((chip) => {
            const val = readouts ? readouts[chip.key] : null;
            const text = val ? fmtComplex(val) : '—';
            return (
              <div className={`chip ${chip.className}`} key={chip.key}>
                <span className="chip-name">{chip.name}</span>
                <span className="chip-val mono" title={text}>
                  {text}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <footer className="foot">
        White-ringed dots mark the current α. Check a group to toggle its line and region together, or click Line /
        Region to toggle each · Drag endpoints or whole segments to adjust · Scroll to zoom · Right-drag to pan ·{' '}
        <kbd>Esc</kbd> cancels a draw tool.
      </footer>
    </div>
  );
}
