# naz

naz (Narrative, Animation, Z-depth) is a JavaScript 3D engine for interactive technical articles. It runs in readers' browsers on WebGL 2 and WebGPU; `naz.js/explain` and `naz.js/explain/sim` add the figure and simulation layers.

## Rules for every change

- Commit every small change on its own. Messages: `add:`, `enhance:`, `fix:` or `remove:` plus two or three words, no attribution or trailers.
- Never mention where the code originally came from, in code, comments or docs.
- Run lint and the unit tests before committing.

## Commands

| Gate | Command |
|---|---|
| Lint | `npm run lint && npm run lint-addons && npm run lint-test && npm run lint-utils` |
| Build | `npm run build` |
| Types | `npm run types`, which writes declarations from the JSDoc and fails on a type it cannot describe |
| Test | `npm run test-unit && npm run test-unit-addons` (set `PUPPETEER_EXECUTABLE_PATH` to a local Chrome if the bundled one is missing) |
| Tree-shaking | `npm run test-treeshake` |
| Run | `npm start`, then open `/site/docs/examples.html` and `/site/docs/mechanical/engine.html` |

## Project-specific rules

- Code style: tabs, single quotes, spaces inside parentheses and brackets (`eslint.config.js`). Reason: one style across the whole tree.
- JSDoc uses `@return` and `@augments`, with types on every `@param` and `@return`. Reason: the docs and type checks read them.
- No allocations in per-frame paths (render, math, simulation steps); reuse module-scoped scratch objects. Reason: garbage-collection pauses show as dropped frames.
- Tests import from `src/`, never `build/`. Reason: tests must cover the source being changed.
- GPU passes never sample the render target they write. Reason: the draw is silently dropped (feedback loop).
- Simulations step on simulated time with a capped fixed step, never per frame. Reason: identical behaviour at 60 and 120 Hz.

## Handoff

Before calling a task done, report: what changed, what did not, which checks ran and their results, remaining risks and unknowns, research done on anything uncertain, that the work was checked twice, and the next recommended action.
