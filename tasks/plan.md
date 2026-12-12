# Implementation Plan: Splash Alliance (스플래시 얼라이언스) — V1

Source spec: [SPEC.md](../SPEC.md)
Source intent: [docs/intent/splash-alliance.md](../docs/intent/splash-alliance.md)
Target implementation agent: `Claude Opus 5.5`
Asset generation models: `Nano Banana 3 (nb3)` & `GPT Image (gpt-image)`

## Overview

Build **Splash Alliance**, a 1-day-cut 1990s *Jagged Alliance*-inspired waterpark mercenary tactical web demo (`2 vs 2` skirmish drawn from a shared 4-mercenary pool, zero duplicate deployment), backed by a **zero-retouch automated asset post-processing pipeline** (`scripts/process-assets.mjs`) and a **dev-only Sprite & Asset Viewer** (`/viewer.html`) for comparing and auditing Nano Banana 3 vs GPT Image pixel-art assets before locking a single active pack into the production build.

## Architecture Decisions

- **Pure simulation vs Canvas/DOM separation:** `src/game/{roster,iso,mapData,pathfinding,combat,ai,state}.ts` import zero DOM/Canvas APIs so Vitest tests execute deterministically in milliseconds and Claude Opus 5.5 can verify rules via TDD before wiring visuals.
- **Single runtime manifest contract (`public/assets/manifest.json`):** Both the playable demo (`index.html`) and the dev-only viewer (`viewer.html`) consume the exact same typed manifest and shared `src/assets/spriteRenderer.ts`, guaranteeing what passes inspection in `/viewer.html` renders identically in battle.
- **Placeholder-first day-1 playability:** `scripts/generate-placeholders.mjs` emits distinct pixel-art placeholders for all 4 mercs (`REX`, `VIX`, `KAI`, `BRUNO`), 4 portraits, 3 tiles, 5 cover props, and `fx_splash` so the entire pipeline, viewer, and 2v2 game are verifiable immediately before raw AI images are dropped in.
- **Zero-retouch normalization in Node (`sharp`):** All background removal (smart alpha / border flood-fill + magenta despill), grid slicing (5×4 sheet or per-state strips), nearest-neighbor downscaling, foot-anchor alignment (`anchorY`), and 2:1 isometric diamond tile masking live in `scripts/process-assets.mjs` + `assets/pipeline.config.json`.
- **Faction-neutral merc sprites + tactical foot-rings:** Because any of the 4 mercenaries can deploy as Ally or Rival (2v2, no duplicates), each merc wears a distinct personal outfit/water-gun silhouette and team allegiance is rendered via crisp cyan/emerald (Ally) vs crimson/amber (Rival) isometric foot-rings and mini Dryness bars.
- **Strict production build isolation:** Vite serves `viewer.html` only in `npm run dev`. `npm run build` outputs ONLY `index.html` and `public/assets/active/` (via build hook/config stripping `candidates/` and excluding `viewer.html`).

## Dependency Graph

```text
Task 1: Vite + TS + Vitest + ESLint scaffold
  │
  ├── Task 2: Manifest schema + Placeholder generator (4 mercs, tiles, props, FX)
  │     │
  │     ├── Task 3: Zero-retouch post-processor (process-assets.mjs + audit report)
  │     │
  │     └── Task 4: Shared pixel-perfect sprite & flip renderer
  │           │
  │           ├── Task 5: Dev Viewer core (4-merc anim + 5x5 tile seam inspectors)
  │           │     └── Task 6: Dev Viewer prop Y-sort + NB3 vs GPT Image compare
  │           │
  │           └── Task 10: Y-sorted iso battle renderer + FX + 2-unit Rival AI
  │                 ▲
  └── Task 7: 4-merc roster, 2v2 draft & 12x12 iso math/map
        │
        ├── Task 8: AP pathfinding, directional cover, combat & 2v2 turn state
        │     │
        │     ├── Task 9: Title Screen & 90s JA 4-Merc Hiring Screen
        │     │
        │     └── Task 10: Y-sorted iso battle renderer + FX + 2-unit Rival AI
        │           │
        │           └── Task 11: 90s JA 2-portrait HUD, Debrief & build isolation
```

## Task List

Full task details, acceptance criteria, and verification checklists live in [tasks/todo.md](./todo.md).

### Phase 1: Foundation & Zero-Retouch Asset Pipeline
- [ ] Task 1: Scaffold Vite + TypeScript + Vitest + ESLint project
- [ ] Task 2: Define manifest contract and procedural placeholder generator
- [ ] Task 3: Build zero-retouch automated asset post-processor (`process-assets.mjs`)

### Checkpoint: Foundation & Pipeline
- [ ] `npm run assets:placeholders && npm run assets:process` succeed cleanly
- [ ] `npm test`, `npm run typecheck`, `npm run lint` pass

### Phase 2: Shared Sprite Renderer & Dev-Only Asset Viewer
- [ ] Task 4: Implement shared pixel-perfect sprite and directional flip renderer
- [ ] Task 5: Build dev-only Sprite Viewer (4-Merc Animation & 5×5 Tile Seam Inspectors)
- [ ] Task 6: Add Prop Y-Sort Inspector and NB3 vs GPT Image Comparison Panel

### Checkpoint: Dev Asset QA Gate
- [ ] `/viewer.html` inspects all 4 mercs (`SE`/`NE` + flipped `SW`/`NW`, 5 states), tiles, props, and side-by-side candidates cleanly
- [ ] Tests and typecheck pass

### Phase 3: Core 2vs2 Tactical Simulation & Mercenary Hiring Flow
- [ ] Task 7: Implement 4-merc shared roster, 2v2 no-duplicate draft & 12×12 iso map math
- [ ] Task 8: Implement AP pathfinding, directional cover, combat & 2v2 turn state machine
- [ ] Task 9: Build Title Screen and 90s JA A.I.M.-style 4-Merc Hiring Screen

### Checkpoint: Core Simulation & Draft
- [ ] All pure game-logic unit tests (`roster`, `iso`, `pathfinding`, `combat`) pass
- [ ] Title → Hire 2 of 4 (auto-assign 2 rivals, no duplicates) → Battle screen flow works

### Phase 4: Isometric Battle, Rival AI, 90s JA HUD & Production Isolation
- [ ] Task 10: Build Y-sorted isometric battle renderer, splash FX and 2-unit Rival AI
- [ ] Task 11: Build 90s JA 2-portrait bottom HUD, Mission Debrief and production build isolation

### Checkpoint: Complete (V1 Ship Gate)
- [ ] `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` all pass
- [ ] `dist/` contains ONLY playable demo + `assets/active/` (no `viewer.html`, no `assets/candidates/`)
- [ ] Full 2vs2 match playthrough verified in browser with zero console errors

## Parallelization Opportunities

- **Safe to parallelize after Task 2:**
  - Stream A (Asset & QA): Task 3 (`process-assets.mjs`) → Task 4 → Task 5 → Task 6
  - Stream B (Core Game Rules): Task 7 (`roster` + `iso` + `mapData`) → Task 8 (`pathfinding` + `combat` + `state`) → Task 9 (`hireScreen`)
- **Must be sequential:** Task 10 merges Stream A (`spriteRenderer`) and Stream B (`state`/`combat`/`pathfinding`), followed by Task 11 (HUD, debrief, production build isolation).
- **Human + AI Asset Generation (Concurrent with Phase 3–4):** As soon as Checkpoint 2 (Dev Viewer) passes, raw Nano Banana 3 and GPT Image assets can be generated, dropped into `assets/raw/{nb3,gpt-image}/`, processed with `npm run assets:process`, and audited live in `/viewer.html` while game implementation continues!

## Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| AI models generate inconsistent frame centers or subtle cell borders in 5×4 sprite sheets | High | `process-assets.mjs` supports configurable inner-cell inset trim, per-state strip fallback, and automatic `anchorY` bottom-row + horizontal center alignment; verified via Onion-Skin in `/viewer.html`. |
| AI models produce anti-aliased halos around magenta/white backgrounds | High | Smart alpha pipeline applies border-seeded BFS flood-fill with tunable tolerance + 1-pass halo erosion/despill and crisp alpha binarization; verified in Prop Alpha Fringe Inspector. |
| Isometric floor tiles show dark corner seams when tiled | Med | Apply an exact 2:1 pixel-art diamond alpha mask (`64×32`) in `process-assets.mjs` and inspect live on a `5×5` isometric carpet in `/viewer.html`. |
| 4 distinct mercenaries × 2 directions increases generation time for 1-day cut | Med | Split character generation **`2 × nb3 + 2 × gpt-image`** instead of duplicating all 4 on both models (cuts character gen volume in half while showcasing both models together in every 2v2 match); procedural placeholders unblock 100% of game/viewer development immediately. |
| Dev-only `viewer.html` or unselected `candidates/` leak into production bundle | Med | Explicitly exclude `viewer.html` from Vite Rollup inputs, strip `dist/assets/candidates/` in Vite build plugin, and enforce with `tests/buildIsolation.test.ts`. |

## Open Questions

None — all requirements, 4-mercenary 2v2 draft rules, zero-retouch constraints, and dev-viewer boundaries are confirmed in [SPEC.md](../SPEC.md).
