import { lerp, sampleAdaptiveCurve } from './complex';
import type { Complex, SegName, Segment } from './complex';
import {
  ADAPTIVE_MAX_DEVIATION_PX,
  ADAPTIVE_MAX_EDGE_PX,
  ADAPTIVE_MAX_DEPTH,
  CURVE_TOLERANCE_PX,
  DEFAULT_VISIBLE,
  LINE_SERIES,
  REGION_ALPHA,
  REGION_BATCH,
  REGION_MAGNITUDE_LIMIT,
  REGION_SERIES,
} from './series';
import type {
  LayerKey,
  LineSampleContext,
  LineSeriesEntry,
  RegionContext,
  SeriesEntry,
  VisibleMap,
} from './series';
import { THEME_PALETTES } from './theme';
import type { Theme } from './theme';

export type { LayerKey, VisibleMap };
export { DEFAULT_VISIBLE };
export type DrawMode = SegName | null;

export interface PlaneCallbacks {
  onSegmentsChange?: (A: Segment | null, B: Segment | null) => void;
  onDrawModeChange?: (mode: DrawMode) => void;
  onPause?: () => void;
  onViewChange?: () => void;
}

type DragState =
  | { kind: 'pan'; startX: number; startY: number; cx: number; cy: number }
  | { kind: 'new'; seg: SegName; startWorld: Complex; start: { x: number; y: number }; current: { x: number; y: number } }
  | { kind: 'endpoint'; seg: SegName; index: number; orig: { p0: Complex; p1: Complex } }
  | { kind: 'segment'; seg: SegName; startWorld: Complex; origP0: Complex; origP1: Complex };

type Hit =
  | { kind: 'endpoint'; seg: SegName; index: number; d: number }
  | { kind: 'segment'; seg: SegName; d: number };

export interface View {
  cx: number;
  cy: number;
  scale: number;
}

const TAU = Math.PI * 2;

const cloneSeg = (seg: Segment | null): Segment | null =>
  seg ? { p0: { ...seg.p0 }, p1: { ...seg.p1 } } : null;

export class PlaneEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: PlaneCallbacks;
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private regionLayer: HTMLCanvasElement;
  private regionCtx: CanvasRenderingContext2D;
  private regionBaseKey = '';
  private regionKey = '';
  private regionHasContent = false;
  private regionView: View | null = null;
  private regionMargin = 0;
  private regionViewportW = 0;
  private regionViewportH = 0;
  private regionLayerCssW = 0;
  private regionLayerCssH = 0;
  private settleTimer: number | null = null;
  private cleanup = new AbortController();

  private staticCurveKey = '';
  private staticCurves: Partial<Record<LayerKey, Complex[][]>> = {};
  private adaptiveCurveKey = '';
  private adaptiveCurveBucket = 0;
  private adaptiveCurves: Partial<Record<LayerKey, Complex[][]>> = {};
  private theme: Theme = 'dark';

  private A: Segment | null = null;
  private B: Segment | null = null;
  private drawMode: DrawMode = 'A';
  private alpha = 0.35;
  private visible: VisibleMap = { ...DEFAULT_VISIBLE };
  private drag: DragState | null = null;
  private hover: Hit | null = null;
  private pointer = { x: -1, y: -1 };
  private view: View = { cx: 0, cy: 0, scale: 45 };
  private viewInit = false;
  private W = 0;
  private H = 0;
  private DPR = 1;

  constructor(canvas: HTMLCanvasElement, callbacks: PlaneCallbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.callbacks = callbacks;
    this.maskCanvas = document.createElement('canvas');
    this.maskCtx = this.maskCanvas.getContext('2d')!;
    this.regionLayer = document.createElement('canvas');
    this.regionCtx = this.regionLayer.getContext('2d')!;

    const signal = this.cleanup.signal;
    canvas.addEventListener('pointerdown', this.onPointerDown, { signal });
    canvas.addEventListener('pointermove', this.onPointerMove, { signal });
    canvas.addEventListener('pointerup', this.onPointerUp, { signal });
    canvas.addEventListener('pointercancel', this.onPointerCancel, { signal });
    canvas.addEventListener('pointerleave', this.onPointerLeave, { signal });
    canvas.addEventListener('wheel', this.onWheel, { signal, passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    window.addEventListener('keydown', this.onKeyDown, { signal });
    window.addEventListener('resize', this.resizeCanvas, { signal });

    if (typeof ResizeObserver !== 'undefined' && canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(this.resizeCanvas);
      this.resizeObserver.observe(canvas.parentElement);
    }
    this.resizeCanvas();
    this.updateCursor();
  }

  private resizeObserver: ResizeObserver | null = null;

  destroy() {
    this.cleanup.abort();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.settleTimer !== null) {
      window.clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
  }

  setVisible(visible: VisibleMap) {
    this.visible = visible;
    this.draw();
  }

  setDrawMode(mode: DrawMode) {
    if (this.drawMode === mode) return;
    this.drawMode = mode;
    this.hover = null;
    this.updateCursor();
    this.draw();
  }

  setAlpha(alpha: number) {
    this.alpha = alpha;
    this.draw();
  }

  fitView() {
    if (!this.viewInit || !this.W || !this.H) return;
    const { A, B, visible, W, H } = this;
    const entries: SeriesEntry[] = [...LINE_SERIES, ...REGION_SERIES].filter(
      (entry) => visible[entry.key] && this.canShowSeries(entry),
    );
    const pts: Complex[] = [];
    if (A) pts.push(A.p0, A.p1);
    if (B) pts.push(B.p0, B.p1);
    if (!pts.length) {
      this.view = this.defaultView();
      this.draw();
      this.callbacks.onViewChange?.();
      return;
    }
    const collectPoints = (entry: SeriesEntry, ctx: LineSampleContext) => {
      if (entry.kind === 'line') {
        return entry.fitPoints ? entry.fitPoints(ctx) : entry.sample(ctx).flat();
      }
      return entry.fitPoints(ctx);
    };

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const include = (p: Complex) => {
      if (p.re < minX) minX = p.re;
      if (p.re > maxX) maxX = p.re;
      if (p.im < minY) minY = p.im;
      if (p.im > maxY) maxY = p.im;
    };
    for (const p of pts) include(p);
    const roughSpan = Math.max(maxX - minX, maxY - minY, 1.4);
    const coreCtx = this.makeLineContext(roughSpan * 0.01);
    for (const entry of entries) {
      if (!entry.fitCore) continue;
      for (const p of collectPoints(entry, coreCtx)) include(p);
    }

    const coreCx = (minX + maxX) / 2;
    const coreCy = (minY + maxY) / 2;
    const coreSpan = Math.max(maxX - minX, maxY - minY, 1.4);
    const limit = 5 * coreSpan;
    const curveTol = coreSpan * 0.01;
    const ctxData = this.makeLineContext(curveTol);
    const includeNearCore = (p: Complex) => {
      if (Math.abs(p.re - coreCx) > limit || Math.abs(p.im - coreCy) > limit) return;
      include(p);
    };
    for (const entry of entries) {
      if (entry.fitCore) continue;
      for (const p of collectPoints(entry, ctxData)) includeNearCore(p);
    }

    const minSpan = 1.4;
    if (maxX - minX < minSpan) {
      const c = (minX + maxX) / 2;
      minX = c - minSpan / 2;
      maxX = c + minSpan / 2;
    }
    if (maxY - minY < minSpan) {
      const c = (minY + maxY) / 2;
      minY = c - minSpan / 2;
      maxY = c + minSpan / 2;
    }
    const pad = Math.min(56, Math.min(W, H) * 0.13);
    const availW = Math.max(60, W - pad * 2);
    const availH = Math.max(60, H - pad * 2);
    const scale = Math.min(availW / (maxX - minX), availH / (maxY - minY));
    this.view.scale = Math.max(0.03, Math.min(4000, scale));
    this.view.cx = (minX + maxX) / 2;
    this.view.cy = (minY + maxY) / 2;
    this.draw();
    this.callbacks.onViewChange?.();
  }

  resetViewToSegments() {
    if (!this.viewInit || !this.W || !this.H) return;
    const { A, B, W, H } = this;
    const pts: Complex[] = [];
    if (A) pts.push(A.p0, A.p1);
    if (B) pts.push(B.p0, B.p1);
    if (!pts.length) {
      this.view = this.defaultView();
      this.draw();
      this.callbacks.onViewChange?.();
      return;
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.re < minX) minX = p.re;
      if (p.re > maxX) maxX = p.re;
      if (p.im < minY) minY = p.im;
      if (p.im > maxY) maxY = p.im;
    }
    const minSpan = 1.4;
    const spanX = Math.max(maxX - minX, minSpan);
    const spanY = Math.max(maxY - minY, minSpan);
    const pad = Math.min(56, Math.min(W, H) * 0.13);
    const availW = Math.max(60, W - pad * 2);
    const availH = Math.max(60, H - pad * 2);
    const scale = Math.min(availW / spanX, availH / spanY);
    this.view.scale = Math.max(0.03, Math.min(4000, scale));
    this.view.cx = (minX + maxX) / 2;
    this.view.cy = (minY + maxY) / 2;
    this.draw();
    this.callbacks.onViewChange?.();
  }

  clear() {
    this.A = null;
    this.B = null;
    this.drawMode = 'A';
    this.drag = null;
    this.hover = null;
    if (this.viewInit) this.view = this.defaultView();
    this.notifySegments();
    this.callbacks.onDrawModeChange?.(this.drawMode);
    this.updateCursor();
    this.draw();
    this.callbacks.onViewChange?.();
  }

  private notifySegments() {
    this.callbacks.onSegmentsChange?.(cloneSeg(this.A), cloneSeg(this.B));
  }

  private segFor(name: SegName) {
    return name === 'A' ? this.A : this.B;
  }

  private segmentsKey() {
    const a = this.A;
    const b = this.B;
    const aKey = a ? `${a.p0.re},${a.p0.im},${a.p1.re},${a.p1.im}` : '-';
    const bKey = b ? `${b.p0.re},${b.p0.im},${b.p1.re},${b.p1.im}` : '-';
    return `${aKey}|${bKey}`;
  }

  private ensureStaticCurves() {
    const key = this.segmentsKey();
    if (key !== this.staticCurveKey) {
      this.staticCurveKey = key;
      this.staticCurves = {};
    }
  }

  private currentScaleBucket() {
    return Math.round(Math.log2(Math.max(this.view.scale, 1e-6)) * 2);
  }

  private hasAdaptiveCurveCache() {
    return Object.keys(this.adaptiveCurves).length > 0;
  }

  private ensureAdaptiveCurves() {
    const key = this.segmentsKey();
    if (key !== this.adaptiveCurveKey) {
      this.adaptiveCurveKey = key;
      this.adaptiveCurves = {};
      this.adaptiveCurveBucket = this.currentScaleBucket();
    } else if (!this.hasAdaptiveCurveCache()) {
      this.adaptiveCurveBucket = this.currentScaleBucket();
    }
  }

  private makeLineContext(tolerance = CURVE_TOLERANCE_PX / this.view.scale): LineSampleContext {
    return { A: this.A, B: this.B, tolerance };
  }

  private makeRegionContext(): RegionContext {
    return {
      ...this.makeLineContext(),
      toScreen: (p) => this.toScreen(p),
      addScreenPolygon: (c, pts) => this.addScreenPolygon(c, pts),
      addScreenPath: (c, pts) => this.addScreenPath(c, pts),
      sampleBoundaryPath: (edges, tolerance) => this.sampleBoundaryPath(edges, tolerance),
      drawAdaptiveRegion: (c, N, evalFn, hasJump, domainA, domainB) =>
        this.drawAdaptiveRegion(c, N, evalFn, hasJump, domainA, domainB),
    };
  }

  private getCurveSeries(series: LineSeriesEntry): Complex[][] {
    if (series.cache === 'static') {
      this.ensureStaticCurves();
      if (!this.staticCurves[series.key]) {
        this.staticCurves[series.key] = series.sample(this.makeLineContext());
      }
      return this.staticCurves[series.key] ?? [];
    }
    this.ensureAdaptiveCurves();
    if (!this.adaptiveCurves[series.key]) {
      this.adaptiveCurves[series.key] = series.sample(this.makeLineContext());
    }
    return this.adaptiveCurves[series.key] ?? [];
  }

  private canShowSeries(series: SeriesEntry) {
    if (!this.A) return false;
    if (series.requiresB && !this.B) return false;
    return true;
  }

  private get palette() {
    return THEME_PALETTES[this.theme];
  }

  private seriesColor(series: { color: string; lightColor: string }) {
    return this.theme === 'light' ? series.lightColor : series.color;
  }

  setTheme(theme: Theme) {
    if (this.theme === theme) return;
    this.theme = theme;
    this.draw();
  }

  getView(): View {
    return { ...this.view };
  }

  setView(view: View) {
    if (!Number.isFinite(view.cx) || !Number.isFinite(view.cy) || !Number.isFinite(view.scale) || view.scale <= 0) {
      return;
    }
    this.view = {
      cx: view.cx,
      cy: view.cy,
      scale: Math.max(0.03, Math.min(4000, view.scale)),
    };
    this.draw();
  }

  setSegments(A: Segment | null, B: Segment | null) {
    this.A = cloneSeg(A);
    this.B = cloneSeg(B);
    this.drag = null;
    this.hover = null;
    this.draw();
  }

  private toScreen(p: Complex) {
    return {
      x: this.W / 2 + (p.re - this.view.cx) * this.view.scale,
      y: this.H / 2 - (p.im - this.view.cy) * this.view.scale,
    };
  }

  private toWorld(x: number, y: number): Complex {
    return {
      re: this.view.cx + (x - this.W / 2) / this.view.scale,
      im: this.view.cy - (y - this.H / 2) / this.view.scale,
    };
  }

  private pointerPos(e: PointerEvent | WheelEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private defaultView(): View {
    return { cx: 0, cy: 0, scale: Math.max(16, Math.min(this.W, this.H) / 11) };
  }

  private niceStep() {
    const raw = 74 / this.view.scale;
    const exp = Math.floor(Math.log10(raw));
    const base = Math.pow(10, exp);
    const frac = raw / base;
    const mult = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10;
    return mult * base;
  }

  private fmtTick(v: number, step: number) {
    const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const val = Math.abs(v) < step * 1e-6 ? 0 : v;
    let s = val.toFixed(decimals);
    if (/^-0(\.0+)?$/.test(s)) s = s.slice(1);
    return s;
  }

  private drawGrid() {
    const { ctx, W, H, view } = this;
    ctx.save();

    const step = this.niceStep();
    const halfW = W / 2 / view.scale;
    const halfH = H / 2 / view.scale;
    const left = view.cx - halfW;
    const right = view.cx + halfW;
    const bottom = view.cy - halfH;
    const top = view.cy + halfH;
    const kx0 = Math.ceil(left / step);
    const kx1 = Math.floor(right / step);
    const ky0 = Math.ceil(bottom / step);
    const ky1 = Math.floor(top / step);

    ctx.strokeStyle = this.palette.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = kx0; k <= kx1; k++) {
      const sx = Math.round(W / 2 + (k * step - view.cx) * view.scale) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
    }
    for (let k = ky0; k <= ky1; k++) {
      const sy = Math.round(H / 2 - (k * step - view.cy) * view.scale) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(W, sy);
    }
    ctx.stroke();

    const origin = this.toScreen({ re: 0, im: 0 });
    const xAxisVisible = origin.y >= 0 && origin.y <= H;
    const yAxisVisible = origin.x >= 0 && origin.x <= W;

    ctx.strokeStyle = this.palette.axis;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    if (xAxisVisible) {
      const sy = Math.round(origin.y) + 0.5;
      ctx.moveTo(0, sy);
      ctx.lineTo(W, sy);
    }
    if (yAxisVisible) {
      const sx = Math.round(origin.x) + 0.5;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, H);
    }
    ctx.stroke();

    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = this.palette.tick;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    let labelY;
    if (xAxisVisible) {
      labelY = origin.y + 16 <= H - 4 ? origin.y + 16 : origin.y - 8;
    } else {
      labelY = origin.y > H ? H - 8 : 16;
    }
    for (let k = kx0; k <= kx1; k++) {
      if (k === 0) continue;
      const v = k * step;
      const sx = W / 2 + (v - view.cx) * view.scale;
      if (sx < 16 || sx > W - 16) continue;
      ctx.fillText(this.fmtTick(v, step), sx, labelY);
    }

    ctx.textBaseline = 'middle';
    let labelX;
    let align: CanvasTextAlign;
    if (yAxisVisible) {
      if (origin.x - 8 >= 30) {
        align = 'right';
        labelX = origin.x - 8;
      } else {
        align = 'left';
        labelX = origin.x + 8;
      }
    } else if (origin.x < 0) {
      align = 'left';
      labelX = 8;
    } else {
      align = 'right';
      labelX = W - 8;
    }
    ctx.textAlign = align;
    for (let k = ky0; k <= ky1; k++) {
      if (k === 0) continue;
      const v = k * step;
      const sy = H / 2 - (v - view.cy) * view.scale;
      if (sy < 10 || sy > H - 10) continue;
      ctx.fillText(this.fmtTick(v, step), labelX, sy);
    }

    if (xAxisVisible && yAxisVisible) {
      if (origin.x >= 10 && origin.x <= W - 10 && origin.y >= 12 && origin.y <= H - 10) {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('0', origin.x - 5, origin.y + 4);
      }
    }
    ctx.restore();
  }

  private distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  private hitTest(sx: number, sy: number): Hit | null {
    const { A, B, visible, W, H } = this;
    if (sx < 0 || sy < 0 || sx > W || sy > H) return null;
    const segs: [SegName, Segment][] = [];
    if (A && visible.lineA) segs.push(['A', A]);
    if (B && visible.lineB) segs.push(['B', B]);
    let best: Hit | null = null;
    for (const [name, seg] of segs) {
      for (let i = 0; i < 2; i++) {
        const p = this.toScreen(i === 0 ? seg.p0 : seg.p1);
        const d = Math.hypot(sx - p.x, sy - p.y);
        if (d <= 12 && (!best || d < best.d)) {
          best = { kind: 'endpoint', seg: name, index: i, d };
        }
      }
    }
    if (best) return best;
    for (const [name, seg] of segs) {
      const p0 = this.toScreen(seg.p0);
      const p1 = this.toScreen(seg.p1);
      const d = this.distToSegment(sx, sy, p0.x, p0.y, p1.x, p1.y);
      if (d <= 9 && (!best || d < best.d)) {
        best = { kind: 'segment', seg: name, d };
      }
    }
    return best;
  }

  private drawDot(p: { x: number; y: number }, color: string, r: number) {
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.palette.bg;
    ctx.stroke();
    ctx.restore();
  }

  private clipPolyEdge(
    points: { x: number; y: number }[],
    inside: (p: { x: number; y: number }) => boolean,
    intersect: (a: { x: number; y: number }, b: { x: number; y: number }) => { x: number; y: number },
  ) {
    const out: { x: number; y: number }[] = [];
    if (!points.length) return out;
    let prev = points[points.length - 1];
    let prevIn = inside(prev);
    for (const cur of points) {
      const curIn = inside(cur);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
      prev = cur;
      prevIn = curIn;
    }
    return out;
  }

  private clipToViewport(points: { x: number; y: number }[]) {
    const { W, H } = this;
    const pad = 4;
    let pts = points;
    pts = this.clipPolyEdge(pts, (p) => p.x >= -pad, (a, b) => {
      const t = (-pad - a.x) / (b.x - a.x);
      return { x: -pad, y: a.y + (b.y - a.y) * t };
    });
    if (pts.length < 3) return [];
    pts = this.clipPolyEdge(pts, (p) => p.x <= W + pad, (a, b) => {
      const t = (W + pad - a.x) / (b.x - a.x);
      return { x: W + pad, y: a.y + (b.y - a.y) * t };
    });
    if (pts.length < 3) return [];
    pts = this.clipPolyEdge(pts, (p) => p.y >= -pad, (a, b) => {
      const t = (-pad - a.y) / (b.y - a.y);
      return { x: a.x + (b.x - a.x) * t, y: -pad };
    });
    if (pts.length < 3) return [];
    pts = this.clipPolyEdge(pts, (p) => p.y <= H + pad, (a, b) => {
      const t = (H + pad - a.y) / (b.y - a.y);
      return { x: a.x + (b.x - a.x) * t, y: H + pad };
    });
    return pts.length >= 3 ? pts : [];
  }

  private addScreenPolygon(c: CanvasRenderingContext2D, rawPts: { x: number; y: number }[]) {
    const { W, H } = this;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of rawPts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1e12 || Math.abs(p.y) > 1e12) return false;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = 4;
    if (maxX < -pad || minX > W + pad || maxY < -pad || minY > H + pad) return false;
    let pts = rawPts;
    if (minX < -pad || maxX > W + pad || minY < -pad || maxY > H + pad) {
      pts = this.clipToViewport(rawPts);
      if (pts.length < 3) return false;
    }
    let area2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      area2 += a.x * b.y - b.x * a.y;
    }
    if (Math.abs(area2) < 1e-9) return false;
    // Keep every subpath wound the same way so overlapping cells union cleanly
    // under the default nonzero fill rule.
    if (area2 < 0) pts = pts.slice().reverse();
    let cx = 0;
    let cy = 0;
    for (const p of pts) {
      cx += p.x;
      cy += p.y;
    }
    cx /= pts.length;
    cy /= pts.length;
    // Grow each cell by half a pixel so adjacent cells overlap slightly and
    // leave no antialiasing seams between fill batches.
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const dx = p.x - cx;
      const dy = p.y - cy;
      const len = Math.hypot(dx, dy);
      const x = len > 1e-6 ? p.x + (dx / len) * 0.5 : p.x;
      const y = len > 1e-6 ? p.y + (dy / len) * 0.5 : p.y;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    return true;
  }

  private drawAdaptiveRegion(
    c: CanvasRenderingContext2D,
    N: number,
    evalFn: (a: Complex, b: Complex) => Complex | null,
    hasJump?: (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => boolean,
    domainA?: Segment,
    domainB?: Segment,
  ) {
    const segA = domainA ?? this.A;
    const segB = domainB ?? this.B;
    if (!segA || !segB) return;
    const maxDepth = ADAPTIVE_MAX_DEPTH;
    let pending = 0;
    c.beginPath();

    const midpoint = (p: Complex, q: Complex): Complex => ({
      re: (p.re + q.re) / 2,
      im: (p.im + q.im) / 2,
    });
    const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
      Math.hypot(p.x - q.x, p.y - q.y);
    const evalScreen = (a: Complex, b: Complex) => {
      const v = evalFn(a, b);
      if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return null;
      return this.toScreen(v);
    };
    const addQuad = (s00: { x: number; y: number }, s10: { x: number; y: number }, s11: { x: number; y: number }, s01: { x: number; y: number }) => {
      const added = this.addScreenPolygon(c, [s00, s10, s11, s01]);
      if (added && ++pending >= REGION_BATCH) {
        c.fill();
        c.beginPath();
        pending = 0;
      }
    };

    function addCell(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
      if (hasJump && hasJump(a0, b0, a1, b1)) {
        if (depth >= maxDepth) return;
        subdivide(a0, b0, a1, b1, depth);
        return;
      }
      const s00 = evalScreen(a0, b0);
      const s10 = evalScreen(a1, b0);
      const s11 = evalScreen(a1, b1);
      const s01 = evalScreen(a0, b1);
      if (!s00 || !s10 || !s11 || !s01) {
        if (depth >= maxDepth) return;
        subdivide(a0, b0, a1, b1, depth);
        return;
      }
      if (depth < maxDepth) {
        const ma = midpoint(a0, a1);
        const mb = midpoint(b0, b1);
        const m0 = evalScreen(ma, b0);
        const m1 = evalScreen(a1, mb);
        const m2 = evalScreen(ma, b1);
        const m3 = evalScreen(a0, mb);
        let needSubdivide = !m0 || !m1 || !m2 || !m3;
        if (!needSubdivide) {
          const corners = [s00, s10, s11, s01];
          for (let k = 0; k < 4; k++) {
            if (dist(corners[k], corners[(k + 1) % 4]) > ADAPTIVE_MAX_EDGE_PX) {
              needSubdivide = true;
              break;
            }
          }
        }
        if (!needSubdivide && m0 && m1 && m2 && m3) {
          const mids = [m0, m1, m2, m3];
          const corners = [s00, s10, s11, s01];
          for (let k = 0; k < 4; k++) {
            const p = corners[k];
            const q = corners[(k + 1) % 4];
            const chordMid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
            if (dist(mids[k], chordMid) > ADAPTIVE_MAX_DEVIATION_PX) {
              needSubdivide = true;
              break;
            }
          }
        }
        if (needSubdivide) {
          subdivide(a0, b0, a1, b1, depth);
          return;
        }
      }
      addQuad(s00, s10, s11, s01);
    };

    function subdivide(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
      const ma = midpoint(a0, a1);
      const mb = midpoint(b0, b1);
      const next = depth + 1;
      addCell(a0, b0, ma, mb, next);
      addCell(ma, b0, a1, mb, next);
      addCell(a0, mb, ma, b1, next);
      addCell(ma, mb, a1, b1, next);
    }

    for (let i = 0; i < N; i++) {
      const a0 = lerp(segA.p0, segA.p1, i / N);
      const a1 = lerp(segA.p0, segA.p1, (i + 1) / N);
      for (let j = 0; j < N; j++) {
        const b0 = lerp(segB.p0, segB.p1, j / N);
        const b1 = lerp(segB.p0, segB.p1, (j + 1) / N);
        addCell(a0, b0, a1, b1, 0);
      }
    }
    if (pending > 0) c.fill();
  }

  private addScreenPath(c: CanvasRenderingContext2D, pts: { x: number; y: number }[]) {
    if (pts.length < 3) return false;
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
    c.closePath();
    return true;
  }

  private sampleBoundaryPath(
    edges: {
      rawAt: (t: number) => Complex;
      valueAt: (raw: Complex, t: number) => Complex | null;
      hasJump?: (raw0: Complex, raw1: Complex) => boolean;
    }[],
    tolerance: number,
  ): { x: number; y: number }[] | null {
    const pts: { x: number; y: number }[] = [];
    for (const edge of edges) {
      const curves = sampleAdaptiveCurve(
        edge.rawAt,
        edge.valueAt,
        edge.hasJump ?? (() => false),
        tolerance,
      );
      if (curves.length !== 1 || curves[0].length < 2) return null;
      for (const p of curves[0]) {
        const s = this.toScreen(p);
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || Math.abs(s.x) > 1e6 || Math.abs(s.y) > 1e6) {
          return null;
        }
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(last.x - s.x, last.y - s.y) > 1e-4) pts.push(s);
      }
    }
    if (pts.length > 1) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (Math.hypot(first.x - last.x, first.y - last.y) < 1e-4) pts.pop();
    }
    return pts.length >= 3 ? pts : null;
  }

  private computeRegionBaseKey() {
    const { A, B, W, H, DPR, visible } = this;
    const aKey = A ? `${A.p0.re},${A.p0.im},${A.p1.re},${A.p1.im}` : '-';
    const bKey = B ? `${B.p0.re},${B.p0.im},${B.p1.re},${B.p1.im}` : '-';
    return [
      W,
      H,
      DPR,
      this.theme,
      aKey,
      bKey,
      ...REGION_SERIES.map((series) => (visible[series.key] ? 1 : 0)),
    ].join('|');
  }

  private regionPanFits() {
    const rv = this.regionView;
    if (!rv || rv.scale !== this.view.scale) return false;
    const dx = (this.view.cx - rv.cx) * this.view.scale;
    const dy = (this.view.cy - rv.cy) * this.view.scale;
    return Math.abs(dx) <= this.regionMargin && Math.abs(dy) <= this.regionMargin;
  }

  private scheduleSettle() {
    if (this.settleTimer !== null) window.clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => {
      this.settleTimer = null;
      const baseKey = this.computeRegionBaseKey();
      if (baseKey !== this.regionBaseKey) {
        this.regionBaseKey = baseKey;
        this.regionKey = `${baseKey}|${this.view.scale}`;
        this.rebuildRegionLayer();
      } else if (this.regionHasContent) {
        const fullKey = `${baseKey}|${this.view.scale}`;
        if (fullKey !== this.regionKey || !this.regionPanFits()) {
          this.regionKey = fullKey;
          this.rebuildRegionLayer();
        }
      }
      const bucket = this.currentScaleBucket();
      if (bucket !== this.adaptiveCurveBucket) {
        this.adaptiveCurveBucket = bucket;
        if (this.hasAdaptiveCurveCache()) this.adaptiveCurves = {};
      }
      this.draw();
    }, 140);
  }

  private rebuildRegionLayer() {
    const viewW = this.W;
    const viewH = this.H;
    this.regionView = { ...this.view };
    this.regionViewportW = viewW;
    this.regionViewportH = viewH;
    this.regionMargin = Math.max(120, Math.min(360, Math.min(viewW, viewH) * 0.35));
    const { A, B, visible } = this;
    const hasVisibleRegions = !!(A && B && REGION_SERIES.some((series) => visible[series.key]));
    if (!hasVisibleRegions) {
      if (this.regionHasContent) {
        this.regionCtx.setTransform(1, 0, 0, 1, 0, 0);
        this.regionCtx.clearRect(0, 0, this.regionLayer.width, this.regionLayer.height);
        this.regionHasContent = false;
      }
      return;
    }
    const layerW = viewW + 2 * this.regionMargin;
    const layerH = viewH + 2 * this.regionMargin;
    this.regionLayerCssW = layerW;
    this.regionLayerCssH = layerH;
    const pxW = Math.max(1, Math.round(layerW * this.DPR));
    const pxH = Math.max(1, Math.round(layerH * this.DPR));
    if (this.maskCanvas.width !== pxW || this.maskCanvas.height !== pxH) {
      this.maskCanvas.width = pxW;
      this.maskCanvas.height = pxH;
      this.regionLayer.width = pxW;
      this.regionLayer.height = pxH;
    }
    const regionCtx = this.regionCtx;
    regionCtx.setTransform(1, 0, 0, 1, 0, 0);
    regionCtx.clearRect(0, 0, this.regionLayer.width, this.regionLayer.height);
    this.regionHasContent = false;

    const paint = (color: string, drawFn: (c: CanvasRenderingContext2D) => void) => {
      const maskCtx = this.maskCtx;
      maskCtx.setTransform(1, 0, 0, 1, 0, 0);
      maskCtx.clearRect(0, 0, this.maskCanvas.width, this.maskCanvas.height);
      maskCtx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
      maskCtx.fillStyle = color;
      drawFn(maskCtx);
      regionCtx.save();
      regionCtx.setTransform(1, 0, 0, 1, 0, 0);
      regionCtx.globalAlpha = REGION_ALPHA;
      regionCtx.drawImage(this.maskCanvas, 0, 0);
      regionCtx.restore();
      this.regionHasContent = true;
    };

    this.W = layerW;
    this.H = layerH;
    try {
      const ctxData = this.makeRegionContext();
      for (const series of REGION_SERIES) {
        if (!visible[series.key]) continue;
        paint(this.seriesColor(series), (c) => series.paint(ctxData, c));
      }
    } finally {
      this.W = viewW;
      this.H = viewH;
    }
  }

  private strokeCurves(curves: Complex[][], color: string, width: number) {
    const { ctx } = this;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    for (const curve of curves) {
      if (curve.length < 2) continue;
      let p = this.toScreen(curve[0]);
      ctx.moveTo(p.x, p.y);
      for (let i = 1; i < curve.length; i++) {
        p = this.toScreen(curve[i]);
        ctx.lineTo(p.x, p.y);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawCurveSet(curves: Complex[][], color: string) {
    this.strokeCurves(curves, color, 3);
    for (const curve of curves) {
      if (curve.length < 2) continue;
      this.drawDot(this.toScreen(curve[0]), color, 4);
      this.drawDot(this.toScreen(curve[curve.length - 1]), color, 4);
    }
  }

  private drawSeriesLines() {
    for (const series of LINE_SERIES) {
      if (!this.visible[series.key] || !this.canShowSeries(series)) continue;
      this.drawCurveSet(this.getCurveSeries(series), this.seriesColor(series));
    }
  }

  private drawSegment(name: SegName, seg: Segment, color: string) {
    const { ctx, drawMode, hover, drag } = this;
    const p0 = this.toScreen(seg.p0);
    const p1 = this.toScreen(seg.p1);
    const segHovered = !drawMode && hover && hover.kind === 'segment' && hover.seg === name;
    const segDragged = drag && drag.kind === 'segment' && drag.seg === name;
    const activeSeg = segHovered || segDragged;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const width = activeSeg ? 4.2 : 3.4;
    // Draw an opaque casing beneath the segment so it reads clearly even when
    // many series curves overlap it.
    ctx.strokeStyle = this.palette.bg;
    ctx.lineWidth = width + 5;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.shadowColor = color;
    ctx.shadowBlur = activeSeg ? 16 : 9;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();

    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len > 36) {
      let nx = -dy / len;
      let ny = dx / len;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
      const lx = (p0.x + p1.x) / 2 + nx * 15;
      const ly = (p0.y + p1.y) / 2 + ny * 15;
      ctx.save();
      ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = this.palette.bg;
      ctx.strokeText(name, lx, ly);
      ctx.fillStyle = color;
      ctx.fillText(name, lx, ly);
      ctx.restore();
    }

    for (let i = 0; i < 2; i++) {
      const p = i === 0 ? p0 : p1;
      const hovered = !drawMode && hover && hover.kind === 'endpoint' && hover.seg === name && hover.index === i;
      const dragged = drag && drag.kind === 'endpoint' && drag.seg === name && drag.index === i;
      const active = hovered || dragged;
      const r = active ? 8 : 6;
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 2.5, 0, TAU);
      ctx.fillStyle = this.palette.bg;
      ctx.fill();
      if (active) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 14;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = active ? 2.5 : 2;
      ctx.strokeStyle = active ? this.palette.markerRing : this.palette.bg;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawMarkerAt(worldPt: Complex, color: string, r: number) {
    const p = this.toScreen(worldPt);
    const { ctx } = this;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = this.palette.markerRing;
    ctx.stroke();
    ctx.restore();
  }

  private drawAlphaMarkers() {
    const { A, B, alpha, visible } = this;
    if (B) {
      const b = lerp(B.p0, B.p1, alpha);
      if (visible.lineB) this.drawMarkerAt(b, this.palette.b, 5);
    }
    if (!A) return;
    const a = lerp(A.p0, A.p1, alpha);
    if (visible.lineA) this.drawMarkerAt(a, this.palette.a, 5);
    const b = B ? lerp(B.p0, B.p1, alpha) : null;
    for (const series of LINE_SERIES) {
      if (!visible[series.key]) continue;
      if (series.requiresB && !b) continue;
      const value = series.evaluate(a, b);
      if (value) this.drawMarkerAt(value, this.seriesColor(series), 6);
    }
  }

  private drawPreview() {
    const { drag, ctx } = this;
    if (!drag || drag.kind !== 'new') return;
    const color = drag.seg === 'A' ? this.palette.a : this.palette.b;
    const p0 = this.toScreen(drag.startWorld);
    const p1 = this.toScreen(this.toWorld(drag.current.x, drag.current.y));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 5]);
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();
    this.drawDot(p0, color, 5);
    this.drawDot(p1, color, 5);
  }

  private draw() {
    const { canvas, ctx, W, H, DPR, A, B, visible } = this;
    if (!W || !H) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = this.palette.bg;
    ctx.fillRect(0, 0, W, H);

    const baseKey = this.computeRegionBaseKey();
    const fullKey = `${baseKey}|${this.view.scale}`;
    if (baseKey !== this.regionBaseKey) {
      this.regionBaseKey = baseKey;
      this.regionKey = fullKey;
      if (this.settleTimer !== null) {
        window.clearTimeout(this.settleTimer);
        this.settleTimer = null;
      }
      this.rebuildRegionLayer();
    }
    let needsSettle = false;
    if (this.regionHasContent && (fullKey !== this.regionKey || !this.regionPanFits())) {
      needsSettle = true;
    }
    if (
      this.hasAdaptiveCurveCache() &&
      this.currentScaleBucket() !== this.adaptiveCurveBucket
    ) {
      needsSettle = true;
    }
    if (needsSettle) this.scheduleSettle();
    if (this.regionHasContent && this.regionView) {
      const rv = this.regionView;
      if (rv.scale === this.view.scale) {
        const dx = (this.view.cx - rv.cx) * this.view.scale;
        const dy = (this.view.cy - rv.cy) * this.view.scale;
        const pxX = Math.round((-this.regionMargin - dx) * this.DPR);
        const pxY = Math.round((-this.regionMargin + dy) * this.DPR);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.regionLayer, pxX, pxY);
        ctx.restore();
      } else {
        const k = this.view.scale / rv.scale;
        const dx0 =
          this.W / 2 +
          (rv.cx - this.view.cx) * this.view.scale -
          (this.regionMargin + this.regionViewportW / 2) * k;
        const dy0 =
          this.H / 2 +
          (this.view.cy - rv.cy) * this.view.scale -
          (this.regionMargin + this.regionViewportH / 2) * k;
        const dw = this.regionLayerCssW * k;
        const dh = this.regionLayerCssH * k;
        ctx.save();
        ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
        ctx.drawImage(
          this.regionLayer,
          0,
          0,
          this.regionLayer.width,
          this.regionLayer.height,
          dx0,
          dy0,
          dw,
          dh,
        );
        ctx.restore();
      }
    }

    this.drawGrid();
    this.drawSeriesLines();
    if (A && visible.lineA) this.drawSegment('A', A, this.palette.a);
    if (B && visible.lineB) this.drawSegment('B', B, this.palette.b);
    this.drawAlphaMarkers();
    this.drawPreview();
  }

  private resizeCanvas = () => {
    const { canvas } = this;
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    const dpr = window.devicePixelRatio || 1;
    if (w === this.W && h === this.H && dpr === this.DPR) return;
    this.W = w;
    this.H = h;
    this.DPR = dpr;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!this.viewInit) {
      this.viewInit = true;
      this.view = this.defaultView();
    }
    this.draw();
  };

  private updateCursor() {
    const { canvas, drag, drawMode } = this;
    if (drag) {
      canvas.style.cursor = drag.kind === 'new' ? 'crosshair' : 'grabbing';
      return;
    }
    if (drawMode) {
      canvas.style.cursor = 'crosshair';
      return;
    }
    const hit = this.hitTest(this.pointer.x, this.pointer.y);
    const prevKey = this.hover ? `${this.hover.kind}:${this.hover.seg}:${this.hover.kind === 'endpoint' ? this.hover.index : ''}` : '';
    const nextKey = hit ? `${hit.kind}:${hit.seg}:${hit.kind === 'endpoint' ? hit.index : ''}` : '';
    this.hover = hit;
    if (hit) canvas.style.cursor = hit.kind === 'endpoint' ? 'grab' : 'move';
    else canvas.style.cursor = 'grab';
    if (prevKey !== nextKey) this.draw();
  }

  private beginPan() {
    this.drag = { kind: 'pan', startX: this.pointer.x, startY: this.pointer.y, cx: this.view.cx, cy: this.view.cy };
  }

  private onPointerDown = (e: PointerEvent) => {
    const { canvas, drawMode } = this;
    if (!this.viewInit || this.drag) return;
    this.pointer = this.pointerPos(e);
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.callbacks.onPause?.();
      this.hover = null;
      this.beginPan();
      if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
      this.updateCursor();
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    this.callbacks.onPause?.();
    this.hover = null;
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);

    if (drawMode) {
      this.drag = {
        kind: 'new',
        seg: drawMode,
        startWorld: this.toWorld(this.pointer.x, this.pointer.y),
        start: { x: this.pointer.x, y: this.pointer.y },
        current: { x: this.pointer.x, y: this.pointer.y },
      };
      this.updateCursor();
      this.draw();
      return;
    }

    const hit = this.hitTest(this.pointer.x, this.pointer.y);
    if (hit) {
      const seg = this.segFor(hit.seg);
      if (!seg) return;
      if (hit.kind === 'endpoint') {
        this.drag = {
          kind: 'endpoint',
          seg: hit.seg,
          index: hit.index,
          orig: { p0: { ...seg.p0 }, p1: { ...seg.p1 } },
        };
      } else {
        this.drag = {
          kind: 'segment',
          seg: hit.seg,
          startWorld: this.toWorld(this.pointer.x, this.pointer.y),
          origP0: { ...seg.p0 },
          origP1: { ...seg.p1 },
        };
      }
      this.updateCursor();
      this.draw();
      return;
    }

    this.beginPan();
    this.updateCursor();
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.viewInit) return;
    this.pointer = this.pointerPos(e);
    if (!this.drag) {
      this.updateCursor();
      return;
    }
    if (this.drag.kind === 'pan') {
      this.view.cx = this.drag.cx - (this.pointer.x - this.drag.startX) / this.view.scale;
      this.view.cy = this.drag.cy + (this.pointer.y - this.drag.startY) / this.view.scale;
      this.draw();
      this.callbacks.onViewChange?.();
      return;
    }
    if (this.drag.kind === 'new') {
      this.drag.current = { x: this.pointer.x, y: this.pointer.y };
      this.draw();
      return;
    }
    const world = this.toWorld(this.pointer.x, this.pointer.y);
    if (this.drag.kind === 'endpoint') {
      const seg = this.segFor(this.drag.seg);
      if (seg) {
        if (this.drag.index === 0) seg.p0 = world;
        else seg.p1 = world;
        this.notifySegments();
        this.draw();
      }
      return;
    }
    if (this.drag.kind === 'segment') {
      const seg = this.segFor(this.drag.seg);
      if (seg) {
        const dx = world.re - this.drag.startWorld.re;
        const dy = world.im - this.drag.startWorld.im;
        seg.p0 = { re: this.drag.origP0.re + dx, im: this.drag.origP0.im + dy };
        seg.p1 = { re: this.drag.origP1.re + dx, im: this.drag.origP1.im + dy };
        this.notifySegments();
        this.draw();
      }
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.drag) return;
    const canvas = this.canvas;
    this.pointer = this.pointerPos(e);
    const d = this.drag;
    this.drag = null;
    if (canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
    if (d.kind === 'new') {
      const endWorld = this.toWorld(this.pointer.x, this.pointer.y);
      const moved = Math.hypot(this.pointer.x - d.start.x, this.pointer.y - d.start.y);
      if (moved >= 4) {
        const seg: Segment = { p0: { ...d.startWorld }, p1: endWorld };
        if (d.seg === 'A') this.A = seg;
        else this.B = seg;
        if (!this.A) this.drawMode = 'A';
        else if (!this.B) this.drawMode = 'B';
        else this.drawMode = null;
        this.hover = null;
        this.notifySegments();
        this.callbacks.onDrawModeChange?.(this.drawMode);
        if (this.A && this.B) this.fitView();
        else this.draw();
        this.updateCursor();
      } else {
        this.hover = null;
        this.updateCursor();
        this.draw();
      }
      return;
    }
    if (d.kind === 'endpoint' || d.kind === 'segment') this.notifySegments();
    this.hover = null;
    this.updateCursor();
    this.draw();
  };

  private onPointerCancel = () => {
    if (!this.drag) return;
    const d = this.drag;
    this.drag = null;
    if (d.kind === 'endpoint' || d.kind === 'segment') {
      const seg = this.segFor(d.seg);
      if (seg) {
        if (d.kind === 'endpoint') {
          seg.p0 = { ...d.orig.p0 };
          seg.p1 = { ...d.orig.p1 };
        } else {
          seg.p0 = { ...d.origP0 };
          seg.p1 = { ...d.origP1 };
        }
      }
    }
    this.hover = null;
    this.notifySegments();
    this.updateCursor();
    this.draw();
  };

  private onPointerLeave = () => {
    if (this.drag) return;
    if (this.hover) {
      this.hover = null;
      this.draw();
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    let changed = false;
    if (this.drag) {
      const d = this.drag;
      if (d.kind === 'endpoint' || d.kind === 'segment') {
        const seg = this.segFor(d.seg);
        if (seg) {
          if (d.kind === 'endpoint') {
            seg.p0 = { ...d.orig.p0 };
            seg.p1 = { ...d.orig.p1 };
          } else {
            seg.p0 = { ...d.origP0 };
            seg.p1 = { ...d.origP1 };
          }
        }
        this.notifySegments();
      }
      this.drag = null;
      changed = true;
    }
    if (this.drawMode) {
      this.drawMode = null;
      this.callbacks.onDrawModeChange?.(this.drawMode);
      changed = true;
    }
    if (changed) {
      this.hover = null;
      this.updateCursor();
      this.draw();
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.viewInit) return;
    e.preventDefault();
    const pos = this.pointerPos(e);
    const before = this.toWorld(pos.x, pos.y);
    const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.03 : 0.0015));
    const nextScale = Math.max(0.03, Math.min(4000, this.view.scale * factor));
    this.view.scale = nextScale;
    this.view.cx = before.re - (pos.x - this.W / 2) / nextScale;
    this.view.cy = before.im + (pos.y - this.H / 2) / nextScale;
    this.pointer = pos;
    this.updateCursor();
    this.draw();
    this.callbacks.onViewChange?.();
  };
}

