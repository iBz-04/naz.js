# naz

naz (Narrative, Animation, Z-depth) is a JavaScript 3D engine for interactive technical articles. It runs in readers' browsers on WebGL 2 and WebGPU; `naz.js/explain` and `naz.js/explain/sim` add the figure and simulation layers.

## Standard

This project targets **standardnet 1.3.0**. Read `core/foundations.md` there first, then the files for this project's profiles and languages. Where this file is stricter than standardnet, this file wins (FND-5). Where it is looser, it is wrong: say so instead of following it.

| Field | Value |
|---|---|
| Profiles | public |
| Languages | JavaScript (ES modules, JSDoc types), GLSL |

## Rules for every change

- Write the spec first and get it approved; then write code (`core/specs.md`).
- No fallbacks, mock data or swallowed errors; fail with a typed, descriptive error (`core/code.md`).
- Never name where imported code came from, in code, comments or docs; licences live only in `sbom.cdx.json` (DOC-8, REPO-3).
- No comments except non-obvious context; no summary documents (CODE-21, DOC-9).
- Commit messages: `add:`, `enhance:`, `fix:` or `remove:` plus two or three words; no attribution of any kind (REPO-7, REPO-9).

## Commands

| Gate | Command |
|---|---|
| Lint | `npm run lint && npm run lint-addons && npm run lint-test && npm run lint-utils` |
| Build | `npm run build` |
| Test | `npm run test-unit && npm run test-unit-addons` (set `PUPPETEER_EXECUTABLE_PATH` to a local Chrome if the bundled one is missing) |
| Tree-shaking | `npm run test-treeshake` |
| Run | `npm start`, then open `/demo/` and `/demo/sim.html` |

## Project-specific rules

- Code style: tabs, single quotes, spaces inside parentheses and brackets (`eslint.config.js`). Reason: one style across the whole tree.
- JSDoc uses `@return` and `@augments`, with types on every `@param` and `@return`. Reason: the docs and type checks read them.
- No allocations in per-frame paths (render, math, simulation steps); reuse module-scoped scratch objects. Reason: garbage-collection pauses show as dropped frames.
- Tests import from `src/`, never `build/`. Reason: tests must cover the source being changed.
- GPU passes never sample the render target they write. Reason: the draw is silently dropped (feedback loop).
- Simulations step on simulated time with a capped fixed step, never per frame. Reason: identical behaviour at 60 and 120 Hz.

## Handoff

Before calling a task done, report: what changed, what did not, which checks ran and their results, remaining risks and unknowns, research done on anything uncertain, that the work was checked twice, and the next recommended action.
