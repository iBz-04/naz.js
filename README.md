# naz

naz (Narrative, Animation, Z-depth) is a JavaScript 3D engine for interactive technical articles. It runs in the browser on WebGL 2 and WebGPU, and adds an explanation layer (figures, sliders, arcball and orbit cameras with inertia, draggable handles, labelled 2D overlays, cutaway and ink-outline materials) and a simulation layer (incompressible flow on the GPU with streak lines, hard-sphere gas, orbits, self-gravitating fluid, vibrating strings and chains, diffusion, boundary layers, Web Audio).

## Quick start

```bash
npm install && npm run build
```

```bash
npm start
```

Then open http://localhost:8080/demo/ and http://localhost:8080/demo/sim.html.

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
| `demo/` | Demo pages: `index.html` (figures) and `sim.html` (simulations) |
| `test/unit/` | QUnit tests run in headless Chrome: 2,123 engine tests, 108 add-on tests |
| `utils/` | Build configuration and the local development server |
| `build/` | Generated bundles (`npm run build`) |
| `sbom.cdx.json` | Software bill of materials with the licences of imported components |
| `SECURITY.md` | Security bug process |


## Documentation

[explanation layer](examples/jsm/explain/index.js), [simulation layer](examples/jsm/explain/sim/index.js), [figure demo](demo/index.html), [simulation demo](demo/sim.html), [running the tests](test/unit/README.md), [licence](LICENSE).
