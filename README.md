# Visualizing Simple Operations on the Complex Plane

An interactive complex-plane visualizer built with Vite, React, and TypeScript. It starts with two line segments parameterized independently: A(α) = A(0) + α(A(1) − A(0)) and B(β) = B(0) + β(B(1) − B(0)), with α and β each ranging from 0 to 1. For an operation f, letting α and β vary independently sweeps out the shaded region f(A(α), B(β)); restricting to the diagonal α = β draws the pointwise curve f(A(α), B(α)).

![Sum and product curves and regions](docs/images/complexvis-simple.png)

## What it shows

The plot shows the two independent segments A(α) and B(β) in the complex plane. At the current slider value, ringed dots mark the diagonal slice β = α, where A(α) and B(α) are evaluated together; the same value drives the pointwise curves and operation readouts. When α and β vary independently, the operation instead fills a shaded region.

| Operation | Region (α, β independent) | Curve (α = β) |
| --- | --- | --- |
| **Sum** | A(α) + B(β) | A(α) + B(α) |
| **Product** | A(α) · B(β) | A(α) · B(α) |
| **Difference** | A(α) − B(β) | A(α) − B(α) |
| **Quotient** | A(α) / B(β) | A(α) / B(α) |
| **Power A^B** | A(α)^B(β) | A(α)^B(α) |
| **Power B^A** | B(β)^A(α) | B(α)^A(α) |
| **Exp** | exp(A(α) + B(β)) | exp(A(α) + B(α)) |
| **Log** | Log(A(α) · B(β)) | Log(A(α) · B(α)) |
| **Ratio** | (A(α) − B(β)) / (A(α) + B(β)) | (A(α) − B(α)) / (A(α) + B(α)) |
| **Log sum** | Log(A(α) + B(β)) | Log(A(α) + B(α)) |
| **Exp product** | exp(A(α) · B(β)) | exp(A(α) · B(α)) |
| **Markoff c** | both roots c of A(α)² + B(β)² + c² = 3A(α)B(β)c | both roots c for A(α), B(α); readout tracks a continuous principal branch |

The **Markoff c** series solves the quadratic c² − 3ab·c + (a² + b²) = 0 for c. Both root branches are tracked continuously across the discriminant square-root cut for the curves, the shaded region, and their current-α markers, and the numerical readout follows the continuous continuation of the principal branch.

Additional curve:

- **Reciprocal** 1 / A(α) — depends only on A, so it has a curve but no α/β region.

The screenshot below shows a denser combination of enabled series:

![Dense combination of curves and regions](docs/images/complexvis-dense.png)

By default only the Sum and Product plots are enabled. Each operation has a single checkbox, and the **Parameters** control switches between showing pointwise curves (α = β), independent-parameter regions (α, β), or both. Curve-only entries such as the reciprocal are hidden in Regions mode. The readout chips at the bottom show the current numerical value for each operation and also toggle visibility.

## Controls

- **Draw A / Draw B**: drag on the complex plane to draw or redraw a segment.
- **Drag endpoints or whole segments**: adjust A(α) and B(β) directly.
- **Endpoints**: open a dropdown to set A(0), A(1), B(0), and B(1) explicitly as real and imaginary numbers. The **Copy A/B values** button copies the exact segment coordinates as JSON for bug reports.
- **Parameters**: switch between Curves (α = β), Both, and Regions (α, β independent).
- **Pan / zoom**: drag empty space (or right-drag) to pan; scroll to zoom.
- **Fit view**: reset the viewport to fit the visible curves and regions.
- **α slider / Play α**: move or animate the diagonal slice β = α, updating the ringed points A(α), B(α) and the curve and readout values.
- **Keyboard shortcuts**: `F` fits the view to visible series, `R` resets the view to contain A and B entirely, `P` plays or pauses α, and `Esc` cancels a draw tool.
- **Hover or focus series controls**: read a description of the operation and its rendering.
- **Theme button**: switch between dark and light modes.

Segment positions, display toggles, parameter mode, α, draw mode, view transform, and theme are saved to `localStorage` and restored on reload.

## Rendering and sampling

The visualizer favors clean curves and regions without recomputing unnecessarily:

- Curves use adaptive sampling so regions with large derivatives or discontinuities are sampled more finely, with the sampling density tied to the viewport.
- Regions are computed using analytic boundaries and fills where practical, with adaptive subdivision as a fallback for difficult branches and folds. Adaptive fallback regions refine independently along each parameter direction, so steep mappings, poles, and branch cuts avoid long sliver polygons. Exp/exp-product regions fall back to adaptive sampling when wrapping or folds make a single boundary path invalid. Principal Log and Log-sum regions additionally split branch-cut cells along the cut and cull off-screen cells, so rapid near-zero cusps stay smooth without excessive subdivision. The Markoff c region adapts both quadratic roots as a paired sheet, keeping the two branches aligned across square-root cuts.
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
- `docs/images/complexvis-simple.png`: screenshot showing the simpler Sum and Product curves and regions.
- `docs/images/complexvis-dense.png`: screenshot showing a denser combination of series.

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
