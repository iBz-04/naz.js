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
npm install naz.js
```

```js
import { Figure } from 'naz.js/explain';
import { ParticleGas } from 'naz.js/explain/sim';
import 'naz.js/explain.css';

const gas = new ParticleGas( { count: 400, dimensions: 2, radius: 0.02 } );

new Figure( document.getElementById( 'gas' ), {
	aspect: 1,
	animated: true,
	fixedStep: 1 / 240,
	step: ( f, h ) => gas.step( h ),
	draw( f, ctx ) {

		const s = f.width / 2;
		for ( let i = 0; i < gas.count; i ++ ) {

			ctx.beginPath();
			ctx.arc( s + gas.position[ 2 * i ] * s, s - gas.position[ 2 * i + 1 ] * s, gas.radius * s, 0, 2 * Math.PI );
			ctx.fill();

		}

	}
} );
```

The engine itself is imported from `naz.js`, and [Getting started](https://www.nazjs.site/site/docs/getting-started.html) shows how to use it with a bundler or straight from a page. Type declarations are included, so TypeScript projects need nothing extra.

To work on naz itself, clone the repository and run:

```bash
npm install && npm start
```

## Repository

| Path | What it is |
|---|---|
| `src/` | The engine: scene graph, math, geometry, materials, WebGL 2 and WebGPU renderers, node shading system |
| `examples/jsm/` | Add-ons, imported as `naz.js/addons/*`: controls, loaders, post-processing, lines, helpers |
| `examples/jsm/explain/` | `naz.js/explain`: figures, shared stage, controls, cameras, handles, overlays, illustrative materials |
| `examples/jsm/explain/sim/` | `naz.js/explain/sim`: GPU fluid and markers, particle gas, N-body, SPH, springs and strings, 1D fields, audio |
| `demo/` | The figures and simulations that the Examples part of the documentation runs; README animations in `media/` |
| `site/` | Documentation site: guide and API overview, with live figures (`site/index.html`) |
| `test/unit/` | QUnit tests run in headless Chrome: 2,118 engine tests, 188 add-on tests |
| `utils/` | Build configuration and the local development server |
| `build/` | Generated bundles (`npm run build`) |
| `types/` | Generated TypeScript declarations (`npm run types`) |
| `sbom.cdx.json` | Software bill of materials with the licences of imported components |
| `SECURITY.md` | Security bug process |

## Documentation

[nazjs.site](https://nazjs.site/)
