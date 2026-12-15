import {
  add,
  cexp,
  clog,
  cpow,
  crossesBranchCut,
  crossesOriginSegment,
  div,
  lerp,
  mul,
  productAt,
  sampleAdaptiveCurve,
  sampleExpCurve,
  sampleLogCurve,
  samplePowerCurve,
  sampleQuotientCurve,
  sub,
  sumAt,
} from './complex';
import type { Complex, PowerKind, SegName, Segment } from './complex';

export type LayerKey =
  | 'lineA'
  | 'lineB'
  | 'lineSum'
  | 'lineProd'
  | 'lineDiff'
  | 'lineQuot'
  | 'linePowAB'
  | 'linePowBA'
  | 'lineExp'
  | 'lineLog'
  | 'regSum'
  | 'regProd'
  | 'regDiff'
  | 'regQuot'
  | 'regPowAB'
  | 'regPowBA'
  | 'regExp'
  | 'regLog';

export type VisibleMap = Record<LayerKey, boolean>;
export type DrawMode = SegName | null;

export const DEFAULT_VISIBLE: VisibleMap = {
  lineA: true,
  lineB: true,
  lineSum: true,
  lineProd: true,
  lineDiff: true,
  lineQuot: true,
  linePowAB: true,
  linePowBA: true,
  lineExp: true,
  lineLog: true,
  regSum: true,
  regProd: true,
  regDiff: true,
  regQuot: true,
  regPowAB: true,
  regPowBA: true,
  regExp: true,
  regLog: true,
};

export interface PlaneCallbacks {
  onSegmentsChange?: (A: Segment | null, B: Segment | null) => void;
  onDrawModeChange?: (mode: DrawMode) => void;
  onPause?: () => void;
}

type DragState =
  | { kind: 'pan'; startX: number; startY: number; cx: number; cy: number }
  | { kind: 'new'; seg: SegName; startWorld: Complex; start: { x: number; y: number }; current: { x: number; y: number } }
  | { kind: 'endpoint'; seg: SegName; index: number; orig: { p0: Complex; p1: Complex } }
  | { kind: 'segment'; seg: SegName; startWorld: Complex; origP0: Complex; origP1: Complex };

type Hit =
  | { kind: 'endpoint'; seg: SegName; index: number; d: number }
  | { kind: 'segment'; seg: SegName; d: number };

interface View {
  cx: number;
  cy: number;
  scale: number;
}

const TAU = Math.PI * 2;
const COLORS = {
  bg: '#0b0e14',
  grid: 'rgba(148, 163, 196, 0.09)',
  axis: 'rgba(174, 190, 222, 0.36)',
  tick: 'rgba(164, 178, 206, 0.64)',
  a: '#4da3ff',
  b: '#ffb347',
  sum: '#b08cff',
  prod: '#ff5c8a',
  powAB: '#2dd4bf',
  powBA: '#a3e635',
  diff: '#ff6b6b',
  quot: '#e879f9',
  exp: '#7dd3fc',
  log: '#fde047',
};

const REGION_ALPHA = 0.16;
const PRODUCT_REGION_N = 48;
const POWER_REGION_N = 56;
const ADAPTIVE_REGION_N = 32;
const ADAPTIVE_MAX_DEPTH = 5;
const ADAPTIVE_MAX_EDGE_PX = 28;
const ADAPTIVE_MAX_DEVIATION_PX = 1.5;
const CURVE_TOLERANCE_PX = 1.25;
const REGION_BATCH = 24;
const REGION_MAGNITUDE_LIMIT = 1e6;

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
  private regionKey = '';
  private regionHasContent = false;
  private regionView: View | null = null;
  private regionMargin = 0;
  private cleanup = new AbortController();

  private staticCurveKey = '';
  private staticCurves: { product?: Complex[]; powerAB?: Complex[][]; powerBA?: Complex[][] } = {};
  private adaptiveCurveKey = '';
  private adaptiveCurves: { quot?: Complex[][]; exp?: Complex[][]; log?: Complex[][] } = {};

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
    const pts: Complex[] = [];
    if (A) pts.push(A.p0, A.p1);
    if (B) pts.push(B.p0, B.p1);
    if (A && B) {
      if (visible.lineSum) pts.push(sumAt(A, B, 0), sumAt(A, B, 1));
      if (visible.regSum) {
        pts.push(add(A.p0, B.p0), add(A.p1, B.p0), add(A.p1, B.p1), add(A.p0, B.p1));
      }
      if (visible.lineProd) {
        for (let i = 0; i <= 180; i++) pts.push(productAt(A, B, i / 180));
      }
      if (visible.regProd) {
        pts.push(mul(A.p0, B.p0), mul(A.p1, B.p0), mul(A.p1, B.p1), mul(A.p0, B.p1));
      }
      if (visible.lineDiff) pts.push(sub(A.p0, B.p0), sub(A.p1, B.p1));
      if (visible.regDiff) {
        pts.push(sub(A.p0, B.p0), sub(A.p1, B.p0), sub(A.p1, B.p1), sub(A.p0, B.p1));
      }
    }
    if (!pts.length) {
      this.view = this.defaultView();
      this.draw();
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

    // Include the power layers when framing the view, ignoring extreme
    // outliers near poles or branch jumps so the rest of the plot stays usable.
    if (A && B) {
      const coreCx = (minX + maxX) / 2;
      const coreCy = (minY + maxY) / 2;
      const coreSpan = Math.max(maxX - minX, maxY - minY, 1.4);
      const limit = 5 * coreSpan;
      const curveTol = coreSpan * 0.01;
      const include = (p: Complex) => {
        if (Math.abs(p.re - coreCx) > limit || Math.abs(p.im - coreCy) > limit) return;
        if (p.re < minX) minX = p.re;
        if (p.re > maxX) maxX = p.re;
        if (p.im < minY) minY = p.im;
        if (p.im > maxY) maxY = p.im;
      };
      const lineSpecs: [PowerKind, boolean][] = [
        ['ab', visible.linePowAB],
        ['ba', visible.linePowBA],
      ];
      for (const [kind, shown] of lineSpecs) {
        if (!shown) continue;
        for (const curve of samplePowerCurve(kind, 300, A, B)) {
          for (const p of curve) include(p);
        }
      }
      const regionSpecs: [PowerKind, boolean][] = [
        ['ab', visible.regPowAB],
        ['ba', visible.regPowBA],
      ];
      for (const [kind, shown] of regionSpecs) {
        if (!shown) continue;
        const baseSeg = kind === 'ab' ? A : B;
        const expSeg = kind === 'ab' ? B : A;
        for (let i = 0; i <= 40; i++) {
          const base = lerp(baseSeg.p0, baseSeg.p1, i / 40);
          for (let j = 0; j <= 40; j++) {
            const exponent = lerp(expSeg.p0, expSeg.p1, j / 40);
            const v = cpow(base, exponent);
            if (v) include(v);
          }
        }
      }
      if (visible.lineQuot) {
        for (const curve of sampleQuotientCurve(A, B, curveTol)) {
          for (const p of curve) include(p);
        }
      }
      if (visible.lineExp) {
        for (const curve of sampleExpCurve(A, B, curveTol)) {
          for (const p of curve) include(p);
        }
      }
      if (visible.lineLog) {
        for (const curve of sampleLogCurve(A, B, curveTol)) {
          for (const p of curve) include(p);
        }
      }
      if (visible.regQuot) {
        for (let i = 0; i <= 36; i++) {
          const a = lerp(A.p0, A.p1, i / 36);
          for (let j = 0; j <= 36; j++) {
            const b = lerp(B.p0, B.p1, j / 36);
            const v = div(a, b);
            if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) include(v);
          }
        }
      }
      if (visible.regExp) {
        for (let i = 0; i <= 36; i++) {
          const a = lerp(A.p0, A.p1, i / 36);
          for (let j = 0; j <= 36; j++) {
            const b = lerp(B.p0, B.p1, j / 36);
            const v = cexp(add(a, b));
            if (v && Math.hypot(v.re, v.im) <= REGION_MAGNITUDE_LIMIT) include(v);
          }
        }
      }
      if (visible.regLog) {
        for (let i = 0; i <= 36; i++) {
          const a = lerp(A.p0, A.p1, i / 36);
          for (let j = 0; j <= 36; j++) {
            const b = lerp(B.p0, B.p1, j / 36);
            const v = clog(mul(a, b));
            if (v) include(v);
          }
        }
      }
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

  private ensureAdaptiveCurves() {
    const bucket = Math.round(Math.log2(Math.max(this.view.scale, 1e-6)) * 2);
    const key = `${this.segmentsKey()}|${bucket}`;
    if (key !== this.adaptiveCurveKey) {
      this.adaptiveCurveKey = key;
      this.adaptiveCurves = {};
    }
  }

  private getProductCurve(): Complex[] {
    this.ensureStaticCurves();
    if (!this.staticCurves.product && this.A && this.B) {
      const N = 240;
      const A = this.A;
      const B = this.B;
      const pts: Complex[] = new Array(N + 1);
      for (let i = 0; i <= N; i++) pts[i] = productAt(A, B, i / N);
      this.staticCurves.product = pts;
    }
    return this.staticCurves.product ?? [];
  }

  private getPowerCurves(kind: PowerKind): Complex[][] {
    this.ensureStaticCurves();
    const prop = kind === 'ab' ? 'powerAB' : 'powerBA';
    if (!this.staticCurves[prop] && this.A && this.B) {
      this.staticCurves[prop] = samplePowerCurve(kind, 300, this.A, this.B);
    }
    return this.staticCurves[prop] ?? [];
  }

  private getAdaptiveCurves(kind: 'quot' | 'exp' | 'log'): Complex[][] {
    this.ensureAdaptiveCurves();
    if (!this.adaptiveCurves[kind] && this.A && this.B) {
      const tolerance = CURVE_TOLERANCE_PX / this.view.scale;
      const curves =
        kind === 'quot'
          ? sampleQuotientCurve(this.A, this.B, tolerance)
          : kind === 'exp'
            ? sampleExpCurve(this.A, this.B, tolerance)
            : sampleLogCurve(this.A, this.B, tolerance);
      this.adaptiveCurves[kind] = curves;
    }
    return this.adaptiveCurves[kind] ?? [];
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

    ctx.strokeStyle = COLORS.grid;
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

    ctx.strokeStyle = COLORS.axis;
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
    ctx.fillStyle = COLORS.tick;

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
    ctx.strokeStyle = COLORS.bg;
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

  private drawSumRegion(c: CanvasRenderingContext2D) {
    const { A, B } = this;
    if (!A || !B) return;
    c.beginPath();
    this.addScreenPolygon(c, [
      this.toScreen(add(A.p0, B.p0)),
      this.toScreen(add(A.p1, B.p0)),
      this.toScreen(add(A.p1, B.p1)),
      this.toScreen(add(A.p0, B.p1)),
    ]);
    c.fill();
  }

  private isSimpleQuad(p: { x: number; y: number }[]) {
    const cross = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) =>
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const intersects = (
      a: { x: number; y: number },
      b: { x: number; y: number },
      c: { x: number; y: number },
      d: { x: number; y: number },
    ) => {
      const d1 = cross(a, b, c);
      const d2 = cross(a, b, d);
      const d3 = cross(c, d, a);
      const d4 = cross(c, d, b);
      return d1 * d2 < 0 && d3 * d4 < 0;
    };
    return !intersects(p[0], p[1], p[2], p[3]) && !intersects(p[1], p[2], p[3], p[0]);
  }

  private drawProductRegion(c: CanvasRenderingContext2D, N: number) {
    const { A, B } = this;
    if (!A || !B) return;
    const corners = [
      mul(A.p0, B.p0),
      mul(A.p1, B.p0),
      mul(A.p1, B.p1),
      mul(A.p0, B.p1),
    ];
    const screenCorners = corners.map((p) => this.toScreen(p));
    if (this.isSimpleQuad(screenCorners)) {
      c.beginPath();
      if (this.addScreenPolygon(c, screenCorners)) c.fill();
      return;
    }
    const as: Complex[] = new Array(N + 1);
    const bs: Complex[] = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      as[i] = lerp(A.p0, A.p1, t);
      bs[i] = lerp(B.p0, B.p1, t);
    }
    let pending = 0;
    c.beginPath();
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const added = this.addScreenPolygon(c, [
          this.toScreen(mul(as[i], bs[j])),
          this.toScreen(mul(as[i + 1], bs[j])),
          this.toScreen(mul(as[i + 1], bs[j + 1])),
          this.toScreen(mul(as[i], bs[j + 1])),
        ]);
        if (added && ++pending >= REGION_BATCH) {
          c.fill();
          c.beginPath();
          pending = 0;
        }
      }
    }
    if (pending > 0) c.fill();
  }

  private drawPowerRegionGrid(c: CanvasRenderingContext2D, kind: PowerKind, N: number) {
    const { A, B } = this;
    if (!A || !B) return;
    const baseSeg = kind === 'ab' ? A : B;
    const expSeg = kind === 'ab' ? B : A;
    const base: Complex[] = new Array(N + 1);
    const exp: Complex[] = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      base[i] = lerp(baseSeg.p0, baseSeg.p1, t);
      exp[i] = lerp(expSeg.p0, expSeg.p1, t);
    }
    const cut = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      cut[i] = crossesBranchCut(base[i], base[i + 1]) ? 1 : 0;
    }
    const row = N + 1;
    const vals: (Complex | null)[] = new Array(row * row);
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j <= N; j++) {
        vals[i * row + j] = cpow(base[i], exp[j]);
      }
    }
    let pending = 0;
    c.beginPath();
    for (let i = 0; i < N; i++) {
      if (cut[i]) continue;
      for (let j = 0; j < N; j++) {
        const v00 = vals[i * row + j];
        const v10 = vals[(i + 1) * row + j];
        const v11 = vals[(i + 1) * row + j + 1];
        const v01 = vals[i * row + j + 1];
        if (!v00 || !v10 || !v11 || !v01) continue;
        const added = this.addScreenPolygon(c, [
          this.toScreen(v00),
          this.toScreen(v10),
          this.toScreen(v11),
          this.toScreen(v01),
        ]);
        if (added && ++pending >= REGION_BATCH) {
          c.fill();
          c.beginPath();
          pending = 0;
        }
      }
    }
    if (pending > 0) c.fill();
  }

  private drawDiffRegion(c: CanvasRenderingContext2D) {
    const { A, B } = this;
    if (!A || !B) return;
    c.beginPath();
    this.addScreenPolygon(c, [
      this.toScreen(sub(A.p0, B.p0)),
      this.toScreen(sub(A.p1, B.p0)),
      this.toScreen(sub(A.p1, B.p1)),
      this.toScreen(sub(A.p0, B.p1)),
    ]);
    c.fill();
  }

  private drawAdaptiveRegion(
    c: CanvasRenderingContext2D,
    N: number,
    evalFn: (a: Complex, b: Complex) => Complex | null,
    hasJump?: (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => boolean,
  ) {
    const { A, B } = this;
    if (!A || !B) return;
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
      const a0 = lerp(A.p0, A.p1, i / N);
      const a1 = lerp(A.p0, A.p1, (i + 1) / N);
      for (let j = 0; j < N; j++) {
        const b0 = lerp(B.p0, B.p1, j / N);
        const b1 = lerp(B.p0, B.p1, (j + 1) / N);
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

  private distanceFromOriginToSegment(seg: Segment) {
    const dx = seg.p1.re - seg.p0.re;
    const dy = seg.p1.im - seg.p0.im;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? -(seg.p0.re * dx + seg.p0.im * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(seg.p0.re + t * dx, seg.p0.im + t * dy);
  }

  private drawQuotientRegion(c: CanvasRenderingContext2D) {
    const { A, B } = this;
    if (!A || !B) return;
    if (this.distanceFromOriginToSegment(B) > 1e-9) {
      const tolerance = CURVE_TOLERANCE_PX / this.view.scale;
      const path = this.sampleBoundaryPath(
        [
          {
            rawAt: (t) => lerp(A.p0, A.p1, t),
            valueAt: (a) => div(a, B.p0),
          },
          {
            rawAt: (t) => lerp(B.p0, B.p1, t),
            valueAt: (b) => div(A.p1, b),
            hasJump: crossesOriginSegment,
          },
          {
            rawAt: (t) => lerp(A.p1, A.p0, t),
            valueAt: (a) => div(a, B.p1),
          },
          {
            rawAt: (t) => lerp(B.p1, B.p0, t),
            valueAt: (b) => div(A.p0, b),
            hasJump: crossesOriginSegment,
          },
        ],
        tolerance,
      );
      if (path && this.addScreenPath(c, path)) {
        c.fill();
        return;
      }
    }
    this.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, div, (_a0, b0, _a1, b1) =>
      crossesOriginSegment(b0, b1),
    );
  }

  private drawExpRegion(c: CanvasRenderingContext2D) {
    const { A, B } = this;
    if (!A || !B) return;
    const tolerance = CURVE_TOLERANCE_PX / this.view.scale;
    const edges: [Complex, Complex, Complex, Complex][] = [
      [A.p0, B.p0, A.p1, B.p0],
      [A.p1, B.p0, A.p1, B.p1],
      [A.p1, B.p1, A.p0, B.p1],
      [A.p0, B.p1, A.p0, B.p0],
    ];
    const path = this.sampleBoundaryPath(
      edges.map(([a0, b0, a1, b1]) => ({
        rawAt: (t: number) => add(lerp(a0, a1, t), lerp(b0, b1, t)),
        valueAt: (raw: Complex) => cexp(raw),
      })),
      tolerance,
    );
    if (path && this.addScreenPath(c, path)) {
      c.fill();
      return;
    }
    this.drawAdaptiveRegion(c, ADAPTIVE_REGION_N, (a, b) => cexp(add(a, b)));
  }

  private branchPower(base: Complex, exponent: Complex, cutSide: number): Complex | null {
    const r = Math.hypot(base.re, base.im);
    if (r === 0) return exponent.re > 0 ? { re: 0, im: 0 } : null;
    const onNegativeAxis = Math.abs(base.im) <= 1e-12 && base.re < 0;
    const arg = onNegativeAxis && cutSide !== 0 ? cutSide * Math.PI : Math.atan2(base.im, base.re);
    const logBase: Complex = { re: Math.log(r), im: arg };
    return cexp(mul(exponent, logBase));
  }

  private basePowerIntervals(seg: Segment): { t0: number; t1: number; cutSide: number }[] | null {
    const cuts: number[] = [];
    const y0 = seg.p0.im;
    const y1 = seg.p1.im;
    const dy = y1 - y0;
    if (Math.abs(dy) < 1e-12) {
      if (Math.abs(y0) < 1e-12) {
        const x0 = seg.p0.re;
        const x1 = seg.p1.re;
        const dx = x1 - x0;
        if (Math.abs(dx) > 1e-14) {
          const tZero = -x0 / dx;
          if (tZero > 1e-9 && tZero < 1 - 1e-9) cuts.push(tZero);
        }
      }
    } else {
      const t = -y0 / dy;
      if (t > 1e-9 && t < 1 - 1e-9) {
        const x = seg.p0.re + t * (seg.p1.re - seg.p0.re);
        if (x <= 0) cuts.push(t);
      }
    }
    const bounds = [0, ...cuts, 1];
    const intervals: { t0: number; t1: number; cutSide: number }[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const t0 = bounds[i];
      const t1 = bounds[i + 1];
      const mid = lerp(seg.p0, seg.p1, (t0 + t1) / 2);
      const cutSide = mid.im < -1e-12 ? -1 : 1;
      intervals.push({ t0, t1, cutSide });
    }
    return intervals;
  }

  private drawPowerRegion(c: CanvasRenderingContext2D, kind: PowerKind) {
    const { A, B } = this;
    if (!A || !B) return;
    const baseSeg = kind === 'ab' ? A : B;
    const expSeg = kind === 'ab' ? B : A;
    const intervals = this.basePowerIntervals(baseSeg);
    const tolerance = CURVE_TOLERANCE_PX / this.view.scale;
    const paths: { x: number; y: number }[][] = [];
    let ok = !!intervals;
    if (intervals) {
      for (const { t0, t1, cutSide } of intervals) {
        const b0 = lerp(baseSeg.p0, baseSeg.p1, t0);
        const b1 = lerp(baseSeg.p0, baseSeg.p1, t1);
        if (Math.hypot(b0.re, b0.im) < 1e-12 || Math.hypot(b1.re, b1.im) < 1e-12) {
          ok = false;
          break;
        }
        const path = this.sampleBoundaryPath(
          [
            {
              rawAt: (t) => lerp(b0, b1, t),
              valueAt: (base) => this.branchPower(base, expSeg.p0, cutSide),
            },
            {
              rawAt: (t) => lerp(expSeg.p0, expSeg.p1, t),
              valueAt: (exponent) => this.branchPower(b1, exponent, cutSide),
            },
            {
              rawAt: (t) => lerp(b1, b0, t),
              valueAt: (base) => this.branchPower(base, expSeg.p1, cutSide),
            },
            {
              rawAt: (t) => lerp(expSeg.p1, expSeg.p0, t),
              valueAt: (exponent) => this.branchPower(b0, exponent, cutSide),
            },
          ],
          tolerance,
        );
        if (!path) {
          ok = false;
          break;
        }
        paths.push(path);
      }
    }
    if (ok) {
      for (const path of paths) {
        if (this.addScreenPath(c, path)) c.fill();
      }
      return;
    }
    this.drawPowerRegionGrid(c, kind, POWER_REGION_N);
  }

  private drawLogRegion(c: CanvasRenderingContext2D) {
    const { A, B } = this;
    if (!A || !B) return;
    const maxDepth = ADAPTIVE_MAX_DEPTH;
    let pending = 0;
    c.beginPath();

    const midpoint = (p: Complex, q: Complex): Complex => ({
      re: (p.re + q.re) / 2,
      im: (p.im + q.im) / 2,
    });
    const dist = (p: { x: number; y: number }, q: { x: number; y: number }) =>
      Math.hypot(p.x - q.x, p.y - q.y);
    const evalWorld = (a: Complex, b: Complex) => clog(mul(a, b));
    const evalScreen = (a: Complex, b: Complex) => {
      const v = evalWorld(a, b);
      if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return null;
      return this.toScreen(v);
    };
    const flushIfNeeded = () => {
      if (pending >= REGION_BATCH) {
        c.fill();
        c.beginPath();
        pending = 0;
      }
    };
    const addQuad = (
      s00: { x: number; y: number },
      s10: { x: number; y: number },
      s11: { x: number; y: number },
      s01: { x: number; y: number },
    ) => {
      if (this.addScreenPolygon(c, [s00, s10, s11, s01])) {
        pending++;
        flushIfNeeded();
      }
    };
    const hasJump = (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
      const z00 = mul(a0, b0);
      const z10 = mul(a1, b0);
      const z11 = mul(a1, b1);
      const z01 = mul(a0, b1);
      return (
        crossesBranchCut(z00, z10) ||
        crossesBranchCut(z10, z11) ||
        crossesBranchCut(z11, z01) ||
        crossesBranchCut(z01, z00)
      );
    };

    interface UvPoint {
      u: number;
      v: number;
      onCut?: boolean;
    }

    const addMappedPolygon = (poly: UvPoint[], a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
      let imSign = 0;
      for (const p of poly) {
        if (p.onCut) continue;
        const a = lerp(a0, a1, p.u);
        const b = lerp(b0, b1, p.v);
        const z = mul(a, b);
        if (Math.abs(z.im) > 1e-12) {
          imSign = z.im > 0 ? 1 : -1;
          break;
        }
      }
      if (imSign === 0) return;
      const screens: { x: number; y: number }[] = [];
      for (const p of poly) {
        const a = lerp(a0, a1, p.u);
        const b = lerp(b0, b1, p.v);
        const v = evalWorld(a, b);
        if (!v || Math.hypot(v.re, v.im) > REGION_MAGNITUDE_LIMIT) return;
        const mapped = p.onCut ? { re: v.re, im: imSign > 0 ? Math.PI : -Math.PI } : v;
        screens.push(this.toScreen(mapped));
      }
      if (this.addScreenPolygon(c, screens)) {
        pending++;
        flushIfNeeded();
      }
    };

    const splitCutCell = (a0: Complex, b0: Complex, a1: Complex, b1: Complex) => {
      const uvCorners: UvPoint[] = [
        { u: 0, v: 0 },
        { u: 1, v: 0 },
        { u: 1, v: 1 },
        { u: 0, v: 1 },
      ];
      const zCorners = [
        mul(a0, b0),
        mul(a1, b0),
        mul(a1, b1),
        mul(a0, b1),
      ];
      const crossings: UvPoint[] = [];
      const addCrossing = (p: UvPoint) => {
        if (!crossings.some((q) => Math.hypot(q.u - p.u, q.v - p.v) < 1e-7)) crossings.push(p);
      };
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        const za = zCorners[i];
        const zb = zCorners[j];
        const dIm = za.im - zb.im;
        if (Math.abs(dIm) < 1e-12) {
          if (Math.abs(za.im) < 1e-12 && Math.max(za.re, zb.re) < 0) return;
          continue;
        }
        const t = za.im / dIm;
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        const tc = Math.min(1, Math.max(0, t));
        const re = za.re + tc * (zb.re - za.re);
        if (re > 0) continue;
        const pa = uvCorners[i];
        const pb = uvCorners[j];
        addCrossing({ u: pa.u + tc * (pb.u - pa.u), v: pa.v + tc * (pb.v - pa.v) });
      }
      if (crossings.length !== 2) return;
      const [c1, c2] = crossings;
      const du = c2.u - c1.u;
      const dv = c2.v - c1.v;
      if (du * du + dv * dv < 1e-14) return;
      const lineVal = (p: UvPoint) => du * (p.v - c1.v) - dv * (p.u - c1.u);
      const clipHalf = (keepPositive: boolean) => {
        const out: UvPoint[] = [];
        for (let i = 0; i < uvCorners.length; i++) {
          const prev = uvCorners[(i + uvCorners.length - 1) % uvCorners.length];
          const cur = uvCorners[i];
          const vPrev = lineVal(prev);
          const vCur = lineVal(cur);
          const prevInside = keepPositive ? vPrev >= -1e-12 : vPrev <= 1e-12;
          const curInside = keepPositive ? vCur >= -1e-12 : vCur <= 1e-12;
          const intersect = (): UvPoint => {
            const t = vPrev / (vPrev - vCur);
            return {
              u: prev.u + t * (cur.u - prev.u),
              v: prev.v + t * (cur.v - prev.v),
              onCut: true,
            };
          };
          if (curInside) {
            if (!prevInside) out.push(intersect());
            out.push({ ...cur, onCut: Math.abs(vCur) <= 1e-9 });
          } else if (prevInside) {
            out.push(intersect());
          }
        }
        return out;
      };
      for (const keepPositive of [true, false]) {
        const poly = clipHalf(keepPositive);
        if (poly.length >= 3) addMappedPolygon(poly, a0, b0, a1, b1);
      }
    };

    const subdivide = (a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) => {
      const ma = midpoint(a0, a1);
      const mb = midpoint(b0, b1);
      const next = depth + 1;
      addCell(a0, b0, ma, mb, next);
      addCell(ma, b0, a1, mb, next);
      addCell(a0, mb, ma, b1, next);
      addCell(ma, mb, a1, b1, next);
    };

    function addCell(a0: Complex, b0: Complex, a1: Complex, b1: Complex, depth: number) {
      if (hasJump(a0, b0, a1, b1)) {
        if (depth < maxDepth) subdivide(a0, b0, a1, b1, depth);
        else splitCutCell(a0, b0, a1, b1);
        return;
      }
      const s00 = evalScreen(a0, b0);
      const s10 = evalScreen(a1, b0);
      const s11 = evalScreen(a1, b1);
      const s01 = evalScreen(a0, b1);
      if (!s00 || !s10 || !s11 || !s01) {
        if (depth < maxDepth) subdivide(a0, b0, a1, b1, depth);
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
        const corners = [s00, s10, s11, s01];
        if (!needSubdivide) {
          for (let k = 0; k < 4; k++) {
            if (dist(corners[k], corners[(k + 1) % 4]) > ADAPTIVE_MAX_EDGE_PX) {
              needSubdivide = true;
              break;
            }
          }
        }
        if (!needSubdivide && m0 && m1 && m2 && m3) {
          const mids = [m0, m1, m2, m3];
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
    }

    for (let i = 0; i < ADAPTIVE_REGION_N; i++) {
      const a0 = lerp(A.p0, A.p1, i / ADAPTIVE_REGION_N);
      const a1 = lerp(A.p0, A.p1, (i + 1) / ADAPTIVE_REGION_N);
      for (let j = 0; j < ADAPTIVE_REGION_N; j++) {
        const b0 = lerp(B.p0, B.p1, j / ADAPTIVE_REGION_N);
        const b1 = lerp(B.p0, B.p1, (j + 1) / ADAPTIVE_REGION_N);
        addCell(a0, b0, a1, b1, 0);
      }
    }
    if (pending > 0) c.fill();
  }

  private computeRegionKey() {
    const { A, B, W, H, DPR, view, visible } = this;
    const aKey = A ? `${A.p0.re},${A.p0.im},${A.p1.re},${A.p1.im}` : '-';
    const bKey = B ? `${B.p0.re},${B.p0.im},${B.p1.re},${B.p1.im}` : '-';
    return [
      W,
      H,
      DPR,
      view.scale,
      aKey,
      bKey,
      visible.regSum ? 1 : 0,
      visible.regProd ? 1 : 0,
      visible.regDiff ? 1 : 0,
      visible.regQuot ? 1 : 0,
      visible.regPowAB ? 1 : 0,
      visible.regPowBA ? 1 : 0,
      visible.regExp ? 1 : 0,
      visible.regLog ? 1 : 0,
    ].join('|');
  }

  private rebuildRegionLayer() {
    const viewW = this.W;
    const viewH = this.H;
    this.regionView = { ...this.view };
    this.regionMargin = Math.max(120, Math.min(360, Math.min(viewW, viewH) * 0.35));
    const { A, B, visible } = this;
    const hasVisibleRegions = !!(
      A &&
      B &&
      (visible.regSum ||
        visible.regProd ||
        visible.regDiff ||
        visible.regQuot ||
        visible.regPowAB ||
        visible.regPowBA ||
        visible.regExp ||
        visible.regLog)
    );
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
      if (visible.regSum) paint(COLORS.sum, (c) => this.drawSumRegion(c));
      if (visible.regProd) paint(COLORS.prod, (c) => this.drawProductRegion(c, PRODUCT_REGION_N));
      if (visible.regDiff) paint(COLORS.diff, (c) => this.drawDiffRegion(c));
      if (visible.regQuot) paint(COLORS.quot, (c) => this.drawQuotientRegion(c));
      if (visible.regPowAB) paint(COLORS.powAB, (c) => this.drawPowerRegion(c, 'ab'));
      if (visible.regPowBA) paint(COLORS.powBA, (c) => this.drawPowerRegion(c, 'ba'));
      if (visible.regExp) paint(COLORS.exp, (c) => this.drawExpRegion(c));
      if (visible.regLog) paint(COLORS.log, (c) => this.drawLogRegion(c));
    } finally {
      this.W = viewW;
      this.H = viewH;
    }
  }

  private drawSumProduct() {
    const { ctx, A, B, visible } = this;
    if (!A || !B) return;
    if (visible.lineSum) {
      const s0 = this.toScreen(sumAt(A, B, 0));
      const s1 = this.toScreen(sumAt(A, B, 1));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = COLORS.sum;
      ctx.lineWidth = 3;
      ctx.shadowColor = COLORS.sum;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.moveTo(s0.x, s0.y);
      ctx.lineTo(s1.x, s1.y);
      ctx.stroke();
      ctx.restore();
      this.drawDot(s0, COLORS.sum, 4);
      this.drawDot(s1, COLORS.sum, 4);
    }

    if (visible.lineProd) {
      const curve = this.getProductCurve();
      if (curve.length >= 2) {
        const p0 = this.toScreen(curve[0]);
        ctx.save();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.strokeStyle = COLORS.prod;
        ctx.lineWidth = 3;
        ctx.shadowColor = COLORS.prod;
        ctx.shadowBlur = 7;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < curve.length; i++) {
          const p = this.toScreen(curve[i]);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.restore();
        this.drawDot(p0, COLORS.prod, 4);
        this.drawDot(this.toScreen(curve[curve.length - 1]), COLORS.prod, 4);
      }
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

  private drawPowers() {
    const { A, B, visible } = this;
    if (!A || !B) return;
    const specs: [PowerKind, string, boolean][] = [
      ['ab', COLORS.powAB, visible.linePowAB],
      ['ba', COLORS.powBA, visible.linePowBA],
    ];
    for (const [kind, color, shown] of specs) {
      if (!shown) continue;
      const curves = this.getPowerCurves(kind);
      this.strokeCurves(curves, color, 3);
      for (const curve of curves) {
        if (curve.length < 2) continue;
        this.drawDot(this.toScreen(curve[0]), color, 4);
        this.drawDot(this.toScreen(curve[curve.length - 1]), color, 4);
      }
    }
  }

  private drawExtraLines() {
    const { ctx, A, B, visible } = this;
    if (!A || !B) return;
    if (visible.lineDiff) {
      const d0 = this.toScreen(sub(A.p0, B.p0));
      const d1 = this.toScreen(sub(A.p1, B.p1));
      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = COLORS.diff;
      ctx.lineWidth = 3;
      ctx.shadowColor = COLORS.diff;
      ctx.shadowBlur = 7;
      ctx.beginPath();
      ctx.moveTo(d0.x, d0.y);
      ctx.lineTo(d1.x, d1.y);
      ctx.stroke();
      ctx.restore();
      this.drawDot(d0, COLORS.diff, 4);
      this.drawDot(d1, COLORS.diff, 4);
    }
    const strokeSet = (curves: Complex[][], color: string) => {
      this.strokeCurves(curves, color, 3);
      for (const curve of curves) {
        if (curve.length < 2) continue;
        this.drawDot(this.toScreen(curve[0]), color, 4);
        this.drawDot(this.toScreen(curve[curve.length - 1]), color, 4);
      }
    };
    if (visible.lineQuot) strokeSet(this.getAdaptiveCurves('quot'), COLORS.quot);
    if (visible.lineExp) strokeSet(this.getAdaptiveCurves('exp'), COLORS.exp);
    if (visible.lineLog) strokeSet(this.getAdaptiveCurves('log'), COLORS.log);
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
    ctx.strokeStyle = color;
    ctx.lineWidth = activeSeg ? 4 : 3;
    ctx.shadowColor = color;
    ctx.shadowBlur = activeSeg ? 16 : 8;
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
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = COLORS.bg;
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
      ctx.strokeStyle = active ? '#ffffff' : COLORS.bg;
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
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }

  private drawAlphaMarkers() {
    const { A, B, alpha, visible } = this;
    if (!A || !B) return;
    const a = lerp(A.p0, A.p1, alpha);
    const b = lerp(B.p0, B.p1, alpha);
    if (visible.lineA) this.drawMarkerAt(a, COLORS.a, 5);
    if (visible.lineB) this.drawMarkerAt(b, COLORS.b, 5);
    if (visible.lineSum) this.drawMarkerAt(add(a, b), COLORS.sum, 6);
    if (visible.lineProd) this.drawMarkerAt(mul(a, b), COLORS.prod, 6);
    if (visible.lineDiff) this.drawMarkerAt(sub(a, b), COLORS.diff, 6);
    if (visible.lineQuot) {
      const q = div(a, b);
      if (q) this.drawMarkerAt(q, COLORS.quot, 6);
    }
    if (visible.lineExp) {
      const e = cexp(add(a, b));
      if (e) this.drawMarkerAt(e, COLORS.exp, 6);
    }
    if (visible.lineLog) {
      const l = clog(mul(a, b));
      if (l) this.drawMarkerAt(l, COLORS.log, 6);
    }
    if (visible.linePowAB) {
      const ab = cpow(a, b);
      if (ab) this.drawMarkerAt(ab, COLORS.powAB, 6);
    }
    if (visible.linePowBA) {
      const ba = cpow(b, a);
      if (ba) this.drawMarkerAt(ba, COLORS.powBA, 6);
    }
  }

  private drawPreview() {
    const { drag, ctx } = this;
    if (!drag || drag.kind !== 'new') return;
    const color = drag.seg === 'A' ? COLORS.a : COLORS.b;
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
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);

    const key = this.computeRegionKey();
    const regionView = this.regionView;
    let panFits = false;
    if (regionView && regionView.scale === this.view.scale) {
      const dx = (this.view.cx - regionView.cx) * this.view.scale;
      const dy = (this.view.cy - regionView.cy) * this.view.scale;
      panFits = Math.abs(dx) <= this.regionMargin && Math.abs(dy) <= this.regionMargin;
    }
    if (key !== this.regionKey || (!panFits && this.regionHasContent)) {
      this.regionKey = key;
      this.rebuildRegionLayer();
    }
    if (this.regionHasContent && this.regionView) {
      const rv = this.regionView;
      const dx = (this.view.cx - rv.cx) * this.view.scale;
      const dy = (this.view.cy - rv.cy) * this.view.scale;
      const pxX = Math.round((-this.regionMargin - dx) * this.DPR);
      const pxY = Math.round((-this.regionMargin + dy) * this.DPR);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.regionLayer, pxX, pxY);
      ctx.restore();
    }

    this.drawGrid();
    if (A && B) {
      this.drawPowers();
      this.drawSumProduct();
      this.drawExtraLines();
    }
    if (A && visible.lineA) this.drawSegment('A', A, COLORS.a);
    if (B && visible.lineB) this.drawSegment('B', B, COLORS.b);
    if (A && B) this.drawAlphaMarkers();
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
    const { canvas, drag, drawMode, A, B } = this;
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
    else canvas.style.cursor = A && B ? 'default' : 'crosshair';
    if (prevKey !== nextKey) this.draw();
  }

  private onPointerDown = (e: PointerEvent) => {
    const { canvas, A, B, drawMode } = this;
    if (!this.viewInit || this.drag) return;
    this.pointer = this.pointerPos(e);
    if (e.button === 1 || e.button === 2) {
      e.preventDefault();
      this.callbacks.onPause?.();
      this.hover = null;
      this.drag = { kind: 'pan', startX: this.pointer.x, startY: this.pointer.y, cx: this.view.cx, cy: this.view.cy };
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

    if (!A || !B) {
      const target: SegName = !A ? 'A' : 'B';
      this.drawMode = target;
      this.drag = {
        kind: 'new',
        seg: target,
        startWorld: this.toWorld(this.pointer.x, this.pointer.y),
        start: { x: this.pointer.x, y: this.pointer.y },
        current: { x: this.pointer.x, y: this.pointer.y },
      };
      this.callbacks.onDrawModeChange?.(this.drawMode);
      this.updateCursor();
      this.draw();
    }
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
  };
}
