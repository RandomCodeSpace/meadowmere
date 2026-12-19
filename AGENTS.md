# Meadowmere

A cozy single-player village and farm builder, played as an installed web app (PWA) on iPhone.
Real-time 3D with three.js behind a fixed isometric camera. No server: the game runs entirely
on the device and saves to local storage.

## Commands

- `pnpm install` once, then `pnpm dev` (local server), `pnpm test` (simulation tests),
  `pnpm build` (type-check + production build into `dist/`), `pnpm preview` (serve `dist/`).
- Models: `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python art/build_buildings.py`
  (or `art/build_nature.py`). Blender is installed on the MacBook only.

## Layout

- `src/sim/` — the game rules. Pure TypeScript: no DOM, no three.js, deterministic, fixed 0.1 s step.
  Everything here is covered by `tests/`. Add a test with every rule change.
- `src/render/` — three.js only. Reads the game state, never changes it.
- `src/input/` — touch and mouse gestures.
- `src/ui/` — the DOM interface drawn over the canvas.
- `src/main.ts` — wires the above together: game loop, saving, tools.
- `art/` — Blender Python that generates every model. `art/common.py` holds the conventions
  (1 unit = 1 tile, front faces -Y, flat colours only). Outputs land in `public/models` and `public/thumbs`.
- `public/probe.html` — standalone page that measures the real frame rate on a phone.

## Rules for every agent, on every machine

- **Commits are signed and carry no co-author line.** No `Co-Authored-By`, no "generated with"
  footers. If this machine cannot produce a signature GitHub verifies, say so instead of pushing.
- **Work on a branch and open a pull request** unless you were told to commit to `main`.
- **Target is iPhone Safari at 60 fps, 120 where the phone allows.** Keep per-frame work free of
  allocations, keep draw calls low (one instanced draw per model), and do not add dependencies
  without a clear need.
- **The simulation stays independent of rendering.** If a feature needs both, put the rule in
  `src/sim/` and the picture in `src/render/`.
- **Original art only.** Do not copy the look, names or characters of existing games.
- **Verify before reporting.** Run `pnpm test` and `pnpm build`; say plainly what you could not check
  (nobody but the owner can test on the real iPhone).

## How the owner wants work distributed

Development is spread across three machines (MacBook, AMIT-PC, a Linux cloud box) and several
models (Claude Fable and Opus, GPT Astra, Gemini Neon and Helium), by expertise and availability,
to balance load. Blender art has gone to Astra on the MacBook. Remote machines work from this
repository: clone, branch, push, pull request.
