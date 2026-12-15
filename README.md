# naz

naz.js is a JavaScript 3D engine for interactive engineering breakdowns, It runs in the browser on WebGL 2 and WebGPU.
I created this because i wanted to understand abstract engineering and physical systems visually and in a systematic manner.

<p align="center">
  <img src="demo/media/fluid.gif" width="100%" alt="Air flowing past a tilted plate: a vortex street with streak lines, simulated on the GPU"><br>
  <sub><b>Wind tunnel</b> · incompressible flow on the GPU, vorticity and streak lines</sub>
</p>

<p align="center">
  <img src="demo/media/figures.gif" width="100%" alt="Left: a four-cylinder engine running without its block, with crankshaft, pistons, valves, camshafts and timing belt. Right: one cylinder cut open, with hatched metal, a fuel injector and the flame spreading above the piston"><br>
  <sub><b>Engine</b> · every part modelled from its real proportions &nbsp;&nbsp;|&nbsp;&nbsp; <b>Cutaway</b> · live section cut, gas and flame through the four strokes</sub>
</p>

## Quick start

```bash
npm install && npm run build
```

```bash
npm start
```

Then open http://localhost:8080/site/ for the documentation, or http://localhost:8080/demo/ and http://localhost:8080/demo/sim.html for the demos.

```js
import { Scene, PerspectiveCamera, BoxGeometry } from 'naz.js';
import { Figure, ArcBall, inkedMesh } from 'naz.js/explain';
import { FluidGrid, NBody, ParticleGas } from 'naz.js/explain/sim';
```

## Repository

| Path | What it is |
|---|---|
| `src/` | The engine: scene graph, math, geometry, materials, WebGL 2 and WebGPU renderers, node shading system |
| `examples/jsm/` | Add-ons, imported as `naz.js/addons/*`: controls, loaders, post-processing, lines, helpers |
| `examples/jsm/explain/` | `naz.js/explain`: figures, shared stage, controls, cameras, handles, overlays, illustrative materials |
| `examples/jsm/explain/sim/` | `naz.js/explain/sim`: GPU fluid and markers, particle gas, N-body, SPH, springs and strings, 1D fields, audio |
| `demo/` | Demo pages: `index.html` (figures) and `sim.html` (simulations); README animations in `media/` |
| `site/` | Documentation site: guide and API overview, with live figures (`site/index.html`) |
| `test/unit/` | QUnit tests run in headless Chrome: 2,123 engine tests, 108 add-on tests |
| `utils/` | Build configuration and the local development server |
| `build/` | Generated bundles (`npm run build`) |
| `sbom.cdx.json` | Software bill of materials with the licences of imported components |
| `SECURITY.md` | Security bug process |

## Documentation

[documentation site](site/index.html), [explanation layer](examples/jsm/explain/index.js), [simulation layer](examples/jsm/explain/sim/index.js), [figure demo](demo/index.html), [simulation demo](demo/sim.html), [running the tests](test/unit/README.md), [licence](LICENSE).
