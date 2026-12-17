# Visualizing Simple Operations on the Complex Plane

An interactive complex-plane visualizer built with Vite, React, and TypeScript. It starts with two line segments, A(α) and B(α), parameterized by α from 0 to 1, then draws the curves and filled regions formed by combining corresponding and independent points on those segments.

![Sum, product, and quotient line and region plots](docs/images/complexvis-quotient.png)

## What it shows

For the current α, the plot displays points A(α) and B(α) together with the values of several complex operations. When α and β vary independently along the two segments, the corresponding operation also defines a shaded region in the complex plane.

Line/region pairs:

- **Sum**: A(α) + B(α), region A(α) + B(β)
- **Product**: A(α) · B(α), region A(α) · B(β)
- **Difference**: A(α) − B(α), region A(α) − B(β)
- **Quotient**: A(α) / B(α), region A(α) / B(β)
- **Power A^B**: A(α)^B(α), region A(α)^B(β)
- **Power B^A**: B(α)^A(α), region B(β)^A(α)
- **Exp**: exp(A(α) + B(α)), region exp(A(α) + B(β))
- **Log**: Log(A(α) · B(α)), region Log(A(α) · B(β))
- **Dot/cross product**: A(α) · conj(B(α)), region A(α) · conj(B(β))
- **Ratio**: (A(α) − B(α)) / (A(α) + B(α)), region (A(α) − B(β)) / (A(α) + B(β))
- **Log sum**: Log(A(α) + B(α)), region Log(A(α) + B(β))
- **Exp product**: exp(A(α) · B(α)), region exp(A(α) · B(β))

Additional curve:

- **Reciprocal** 1 / A(α)

The screenshot below shows a denser combination of enabled series:

![Visualizing Simple Operations on the Complex Plane screenshot](docs/images/complexvis-screenshot.png)

By default only the Sum and Product plots are enabled. Each operation has a single checkbox, and the **Parameters** control switches between showing curves (α = β), regions (α, β independent), or both. Curve-only entries such as the reciprocal are hidden in Regions mode. The readout chips at the bottom show the current numerical value for each operation and also toggle visibility.

## Controls

- **Draw A / Draw B**: drag on the complex plane to draw or redraw a segment.
- **Drag endpoints or whole segments**: adjust A(α) and B(α) directly.
- **Endpoints**: open a dropdown to set A(0), A(1), B(0), and B(1) explicitly as real and imaginary numbers. The **Copy A/B values** button copies the exact segment coordinates as JSON for bug reports.
- **Parameters**: switch between Curves (α = β), Both, and Regions (α, β independent).
- **Pan / zoom**: drag empty space (or right-drag) to pan; scroll to zoom.
- **Fit view**: reset the viewport to fit the visible curves and regions.
- **α slider / Play α**: inspect or animate the corresponding pair of points.
- **Keyboard shortcuts**: `F` fits the view to visible series, `R` resets the view to contain A and B entirely, `P` plays or pauses α, and `Esc` cancels a draw tool.
- **Hover or focus series controls**: read a description of the operation and its rendering.
- **Theme button**: switch between dark and light modes.

Segment positions, display toggles, parameter mode, α, draw mode, view transform, and theme are saved to `localStorage` and restored on reload.

## Rendering and sampling

The visualizer favors clean curves and regions without recomputing unnecessarily:

- Curves use adaptive sampling so regions with large derivatives or discontinuities are sampled more finely, with the sampling density tied to the viewport.
- Regions are computed using analytic boundaries and fills where practical, with adaptive subdivision as a fallback for difficult branches and folds. Adaptive fallback regions refine independently along each parameter direction, so steep mappings, poles, and branch cuts avoid long sliver polygons. Exp/exp-product regions fall back to adaptive sampling when wrapping or folds make a single boundary path invalid. Principal Log and Log-sum regions additionally split branch-cut cells along the cut and cull off-screen cells, so rapid near-zero cusps stay smooth without excessive subdivision.
- Curve and region results are cached, with a padded region bitmap allowing efficient panning. Zoom and pan trigger a deferred settle rebuild rather than rebuilding the scene on every pointer event.
- Series that are not currently visible are not rendered or evaluated for display.

## Project structure

- `src/complex.ts`: complex arithmetic, branch handling, formatting, and adaptive curve sampling.
- `src/plane.ts`: canvas renderer, view transform, pointer interactions, curve/region caching, and deferred rebuild logic.
- `src/series/`: one module per line or region series, plus shared helpers, the adaptive region fallback grid, and the series registry. Each entry implements the uniform `LineSeriesEntry` or `RegionSeriesEntry` interface.
- `src/series/adaptiveRegion.ts`: shared directional adaptive grid used by region fallbacks.
- `src/series/seriesSampling.test.ts`: sampling-quality regression tests that measure screen-space deviation and jagged-chord density across every line series, multiple segment configurations, and multiple viewport scales.
- `src/series/regionSampling.test.ts`: region regression tests for the adaptive edge budget and image coverage across all region series, including pole, branch, fold, and exponential-wrap configurations.
- `src/parameterMode.ts`: the Curves / Both / Regions parameter-mode model and helpers for deriving the visible layer map.
- `src/endpoints.ts`: numeric endpoint draft formatting/parsing for the Endpoints editor.
- `src/App.tsx`: React UI, legend/readout controls, tooltips, animation, and localStorage persistence.
- `src/theme.ts`: dark and light canvas palettes.
- `src/index.css`: application styling, including light/dark theme overrides.
- `public/favicon.svg`: custom complex-plane favicon.
- `docs/images/complexvis-quotient.png`: screenshot showing the simpler sum, product, and quotient plots.
- `docs/images/complexvis-screenshot.png`: screenshot showing a denser combination of series.

## Development

Requires Node.js and npm.

```bash
npm install
npm run dev
npm run build
npm run lint
npm test
npm run preview
```

- `npm run dev` starts the Vite development server.
- `npm run build` type-checks with TypeScript and builds the production bundle.
- `npm run lint` runs Oxlint.
- `npm test` runs the Vitest suite, including curve-sampling quality checks across all line series, segment configurations, and viewport scales, plus region adaptive-geometry and coverage checks.
- `npm run preview` serves the production build locally.
- `npm run deploy` builds and deploys through Firebase (`firebase.json` / `.firebaserc` must be configured for the target project).
