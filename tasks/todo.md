# Task List: Splash Alliance (스플래시 얼라이언스) — V1

Source plan: [tasks/plan.md](./plan.md)
Source spec: [SPEC.md](../SPEC.md)
Implementation agent: `Claude Opus 5.5`

---

## Phase 1: Foundation & Zero-Retouch Asset Pipeline

## Task 1: Scaffold Vite + TypeScript + Vitest + ESLint project

**Description:** Initialize the TypeScript Vite project with strict compiler settings, Vitest test runner, ESLint flat config, and `sharp` dependency, configuring `vite.config.ts` so `index.html` is the sole production entry while `viewer.html` is served only during `npm run dev`.

**Acceptance criteria:**
- [ ] `package.json` defines all SPEC commands (`dev`, `build`, `preview`, `test`, `typecheck`, `lint`, `assets:placeholders`, `assets:process`).
- [ ] `tsconfig.json` enables `"strict": true` and passes `npm run typecheck`.
- [ ] `vite.config.ts` bundles only `index.html` on `npm run build` and strips `assets/candidates/` from `dist/`.

**Verification:**
- [ ] Tests pass: `npm test -- --passWithNoTests`
- [ ] Build succeeds: `npm run typecheck && npm run lint && npm run build`
- [ ] Manual check: `npm run dev` serves placeholder `index.html` cleanly at `http://localhost:5173/`.

**Dependencies:** None

**Files likely touched:**
- `package.json`
- `tsconfig.json`
- `vite.config.ts`
- `eslint.config.js`
- `index.html`

**Estimated scope:** Medium (5 files)

---

## Task 2: Define manifest contract and procedural placeholder generator

**Description:** Create the canonical asset pipeline config (`assets/pipeline.config.json`), default slot selection map (`assets/selection.json`), typed runtime manifest loader (`src/assets/manifest.ts`), and `scripts/generate-placeholders.mjs` to generate visually distinct pixel-art placeholders for all 4 mercenaries (`merc_rex`, `merc_vix`, `merc_kai`, `merc_bruno` in `SE`/`NE` 5-state sheets + 4 portraits), 3 floor tiles, 5 cover props, and `fx_splash`.

**Acceptance criteria:**
- [ ] `npm run assets:placeholders` creates valid PNGs for every required slot in `SPEC.md` matching exact frame dimensions (`64×64` mercs/portraits/half-props, `64×96` full-props, `64×32` tiles, `48×48` FX) and writes `public/assets/manifest.json`.
- [ ] Each of the 4 placeholder mercenaries uses its distinct personal color palette and water-gun silhouette with visible frame variation across `idle`/`walk`/`crouch`/`shoot`/`soaked`.
- [ ] `tests/manifest.test.ts` validates the generated manifest schema and verifies every referenced PNG exists on disk.

**Verification:**
- [ ] Tests pass: `npm test -- tests/manifest.test.ts`
- [ ] Build succeeds: `npm run assets:placeholders && npm run typecheck`
- [ ] Manual check: Inspect `public/assets/manifest.json` and confirm all 4 mercs, 4 portraits, 3 tiles, 5 props, and `fx_splash` entries are present.

**Dependencies:** Task 1

**Files likely touched:**
- `assets/pipeline.config.json`
- `assets/selection.json`
- `scripts/generate-placeholders.mjs`
- `src/assets/manifest.ts`
- `tests/manifest.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 3: Build zero-retouch automated asset post-processor (`process-assets.mjs`)

**Description:** Implement `scripts/process-assets.mjs` using `sharp` + raw RGBA buffer operations to process raw PNG drops from `assets/raw/nb3/` and `assets/raw/gpt-image/` with zero manual pixel retouching: smart alpha / border-seeded BFS flood-fill background removal with magenta despill, grid slicing (both 5×4 combined sheets and per-state horizontal strips), nearest-neighbor downscaling, foot-anchor (`anchorY`) alignment, 2:1 isometric diamond tile masking, `reports/asset-audit.json` metrics generation, and `assets/selection.json`-driven assembly into `public/assets/active/` and `public/assets/candidates/`.

**Acceptance criteria:**
- [ ] Border-seeded flood-fill cleanly strips solid chroma backgrounds (`#FF00FF` or sampled corner color) while preserving interior opaque pixels and native alpha inputs.
- [ ] Foot-anchor normalization places the bottom-most opaque pixel row of every character/prop frame on `anchorY` and centers horizontally on `anchorX`; floor tiles are clipped to an exact 2:1 pixel-art diamond (`64×32`).
- [ ] Running `npm run assets:process` emits `public/assets/active/`, `public/assets/candidates/{nb3,gpt-image}/`, `public/assets/manifest.json`, and `reports/asset-audit.json` (falling back gracefully to placeholders for slots without raw AI PNGs yet).

**Verification:**
- [ ] Tests pass: `npm test -- tests/pipeline.test.ts`
- [ ] Build succeeds: `npm run assets:process && npm run typecheck`
- [ ] Manual check: Inspect `reports/asset-audit.json` and confirm metrics (frame count, height variance, alpha coverage, seam score) are populated cleanly.

**Dependencies:** Task 2

**Files likely touched:**
- `scripts/process-assets.mjs`
- `tests/pipeline.test.ts`
- `assets/raw/nb3/.gitkeep`
- `assets/raw/gpt-image/.gitkeep`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 1–3 (Foundation & Pipeline)
- [ ] `npm run assets:placeholders && npm run assets:process` both complete with exit code 0
- [ ] `npm test`, `npm run typecheck`, `npm run lint` all pass
- [ ] Active manifest & placeholder PNGs are ready for both Viewer and Game

---

## Phase 2: Shared Sprite Renderer & Dev-Only Asset Viewer

## Task 4: Implement shared pixel-perfect sprite and directional flip renderer

**Description:** Build `src/assets/spriteRenderer.ts` used by both the playable game and dev viewer to draw manifest-backed sprites with `imageSmoothingEnabled = false`, integer pixel coordinates, foot-anchor alignment, and runtime horizontal mirroring (`SE → SW`, `NE → NW`).

**Acceptance criteria:**
- [ ] `resolveDirectionRender('SW')` maps to `{ sourceDir: 'SE', flipX: true }` and `'NW'` maps to `{ sourceDir: 'NE', flipX: true }` (Option B 2-unique + flip invariant).
- [ ] Drawing any frame aligns its `(anchorX, anchorY)` accurately to the target world pixel coordinate under both normal and horizontally mirrored renders.
- [ ] Unit tests verify direction mapping, frame index clamping/looping, and anchor math.

**Verification:**
- [ ] Tests pass: `npm test -- tests/spriteRenderer.test.ts`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Review anchor alignment formulas for mirrored vs non-mirrored frames.

**Dependencies:** Task 2

**Files likely touched:**
- `src/assets/spriteRenderer.ts`
- `tests/spriteRenderer.test.ts`

**Estimated scope:** Small (2 files)

---

## Task 5: Build dev-only Sprite Viewer (4-Merc Animation & 5×5 Tile Seam Inspectors)

**Description:** Create the dev-only `viewer.html` entry and core inspector modules allowing developers to inspect all 4 mercenaries (`REX`, `VIX`, `KAI`, `BRUNO`) and `fx_splash` across `SE`/`NE` + live flipped `SW`/`NW` and all 5 states (play/pause/step, FPS, zoom 1×–8×, anchor crosshair, bounding box, 30% onion-skin, Ally/Rival foot-ring preview) plus a `5×5` isometric tile carpet inspector for `tile_nonslip`, `tile_deck`, and animated 3-frame `tile_water`.

**Acceptance criteria:**
- [ ] Opening `http://localhost:5173/viewer.html` loads `public/assets/manifest.json` and lets the user switch between all 4 mercs, 4 diagonal directions, 5 animation states, zoom levels, and debug overlays (crosshair, bbox, onion-skin, team ring).
- [ ] Tile Seam Inspector renders a seamless `5×5` isometric diamond carpet with live 3-frame water ripple playback and optional diamond grid outline toggle.
- [ ] Zero console errors when switching assets, directions, or states.

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Open `/viewer.html` in browser during `npm run dev`, test all 4 mercs, onion-skin, team-ring toggle, and `5×5` water tile animation.

**Dependencies:** Task 3, Task 4

**Files likely touched:**
- `viewer.html`
- `src/viewer/viewerMain.ts`
- `src/viewer/animInspector.ts`
- `src/viewer/tileInspector.ts`

**Estimated scope:** Medium (4 files)

---

## Task 6: Add Prop Y-Sort Inspector and NB3 vs GPT Image Comparison Panel

**Description:** Extend `/viewer.html` with the Prop Alpha & Y-Sort Inspector (all 5 cover props with high-contrast alpha fringe backdrops and an interactive character placed behind vs in front of each prop) and the Side-by-Side Comparison Panel supporting both same-slot `nb3` vs `gpt-image` candidates (tiles/props/FX) and cross-merc `2 × nb3` vs `2 × gpt-image` lineup comparison alongside metrics from `reports/asset-audit.json`.

**Acceptance criteria:**
- [ ] Prop Inspector displays all 5 cover props (`sunbed`, `flamingo`, `icebox`, `umbrella`, `lifeguard`) with backdrop switcher (`checkerboard`, `black`, `magenta`, `pool`) and live behind/in-front character Y-sort toggle.
- [ ] Compare Panel supports synchronized side-by-side playback for both same-slot `nb3` vs `gpt-image` candidates and cross-merc (`nb3` mercs vs `gpt-image` mercs) scale/palette harmony checks, surfacing `reports/asset-audit.json` metrics.
- [ ] `viewer.html` remains completely unlinked from `index.html`.

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Verify prop behind/in-front Y-sort occlusion and side-by-side NB3 vs GPT Image tab in `/viewer.html`.

**Dependencies:** Task 5

**Files likely touched:**
- `src/viewer/propInspector.ts`
- `src/viewer/compareInspector.ts`
- `src/viewer/viewerMain.ts`

**Estimated scope:** Medium (3 files)

---

## Checkpoint: After Tasks 4–6 (Dev Asset QA Gate)
- [ ] All tests, typecheck, and lint pass
- [ ] `/viewer.html` is fully operational for auditing real Nano Banana 3 & GPT Image asset drops
- [ ] (Optional parallel milestone) Drop first batch of AI sprites into `assets/raw/{nb3,gpt-image}/`, run `npm run assets:process`, and inspect live in `/viewer.html`

---

## Phase 3: Core 2vs2 Tactical Simulation & Mercenary Hiring Flow

## Task 7: Implement 4-merc shared roster, 2v2 no-duplicate draft & 12×12 iso map math

**Description:** Implement pure simulation modules for the shared 4-mercenary roster (`REX`, `VIX`, `KAI`, `BRUNO` with distinct stats/water-gun archetypes), strict 2v2 draft validation (exactly 2 hired allies + 2 remaining rivals, zero duplicates), 2:1 isometric projection/inverse screen-to-tile picking, and the `12×12` waterpark arena map layout with cover props and opposing 2-unit spawn points.

**Acceptance criteria:**
- [ ] `buildSquadDraft()` accepts exactly 2 unique `MercId`s, returns `[ally1, ally2]` and the remaining `[rival1, rival2]`, and throws on duplicate or invalid counts.
- [ ] `gridToScreen()` and `screenToGrid()` round-trip accurately across all 144 tiles of the `12×12` arena (`TILE_W = 64`, `TILE_H = 32`).
- [ ] `createWaterparkMap()` places non-slip tiles, wooden deck, shallow pool (`tile_water`), 8–10 half/full cover props, and unobstructed 2v2 spawn points.

**Verification:**
- [ ] Tests pass: `npm test -- tests/roster.test.ts tests/iso.test.ts`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Confirm map cover lanes allow flanking around central pool and cover props.

**Dependencies:** Task 1

**Files likely touched:**
- `src/game/roster.ts`
- `src/game/iso.ts`
- `src/game/mapData.ts`
- `tests/roster.test.ts`
- `tests/iso.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 8: Implement AP pathfinding, directional cover, combat & 2v2 turn state machine

**Description:** Implement pure tactical rules in `src/game/pathfinding.ts`, `src/game/combat.ts`, and `src/game/state.ts`: 4-way diagonal BFS pathfinding with `tile_water` `2 AP` movement cost and obstacle/unit blocking, line-of-sight & directional half/full cover evaluation, merc-specific weapon range/accuracy/shot-AP/damage math, stance toggle (`2 AP`, auto-stand on move), free 2-ally switching during Player Turn, soak-down handling, and 2v2 Victory/Defeat transitions.

**Acceptance criteria:**
- [ ] Pathfinding respects AP budgets, blocks cover props and living units, and charges `2 AP` per `tile_water` tile (`1 AP` on deck/nonslip).
- [ ] `calculateShotPreview()` applies each merc's `baseAcc`, `maxRange`, directional cover (`half -25%`, `full -45%`), and crouch modifiers (`+10%` attacker / `-15%` target), clamped to `[15%, 95%]`.
- [ ] State machine supports switching active living ally freely during Player Turn, marks units `soaked` at `0` dryness, and resolves Victory (all 2 rivals soaked) and Defeat (all 2 allies soaked).

**Verification:**
- [ ] Tests pass: `npm test -- tests/pathfinding.test.ts tests/combat.test.ts`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Review test coverage for edge cases (moving while crouched, switching to soaked ally blocked, out-of-range shot blocked).

**Dependencies:** Task 7

**Files likely touched:**
- `src/game/pathfinding.ts`
- `src/game/combat.ts`
- `src/game/state.ts`
- `tests/pathfinding.test.ts`
- `tests/combat.test.ts`

**Estimated scope:** Medium (5 files)

---

## Task 9: Build Title Screen and 90s JA A.I.M.-style 4-Merc Hiring Screen

**Description:** Create the 90s boxed-game retro CSS styling, Title Screen overlay, and 90s JA A.I.M.-style 4-Mercenary Hiring Screen (`src/game/hireScreen.ts`) displaying all 4 mercenary profile cards (framed `64×64` portrait, callsign, water-gun type, bio, stat bars), allowing the player to toggle up to 2 hired allies while automatically tagging the remaining 2 as Rival Squad (no duplicates), and routing smoothly into Battle.

**Acceptance criteria:**
- [ ] Title Screen presents 90s boxed-game styling and transitions cleanly to the 4-Merc Hiring Screen on `[ HIRE SQUAD ]`.
- [ ] Hiring Screen displays all 4 mercs with their manifest portraits and stats; selecting 2 enables `[ DEPLOY SQUAD (2/2) ]` and marks the unselected 2 as `RIVAL SQUAD` with duplicate selection impossible.
- [ ] Clicking Deploy initializes a valid 2v2 battle state via `buildSquadDraft()` and transitions to the battle view.

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Open `/` in browser, test Title → Hiring Screen selection toggles (0/2, 1/2, 2/2, deselect & swap) → Deploy.

**Dependencies:** Task 2, Task 8

**Files likely touched:**
- `src/game/hireScreen.ts`
- `src/main.ts`
- `src/styles.css`
- `index.html`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 7–9 (Core Simulation & Hiring Flow)
- [ ] All pure logic unit tests (`roster`, `iso`, `pathfinding`, `combat`) pass 100%
- [ ] Title → 4-Merc Hiring Screen → Battle screen bootstrap works with zero console errors
- [ ] Human sanity check on 90s JA hiring card readability

---

## Phase 4: Isometric Battle, Rival AI, 90s JA HUD & Production Isolation

## Task 10: Build Y-sorted isometric battle renderer, splash FX and 2-unit Rival AI

**Description:** Implement the HTML5 Canvas 2D Y-sorted isometric renderer (`src/game/renderer.ts`) drawing animated water ripples, cover props, all 4 mercenaries with cyan/crimson team foot-rings and active ally brackets, reachable tile highlights, hover Hit%/Cover tooltip, smooth step-by-step walk animations, pixel water-stream projectile + `fx_splash` burst + floating combat text, and the readable 2-unit Rival AI (`src/game/ai.ts`) with unit tests.

**Acceptance criteria:**
- [ ] Props and all 4 mercenaries render in correct isometric Y-sort order (`x + y` depth) with `imageSmoothingEnabled = false` and crisp Ally (cyan/green) vs Rival (crimson/amber) foot-rings & mini Dryness bars.
- [ ] Player can click reachable tiles to move (animating `walk` + diagonal facing), hover rivals in shoot mode to see live Hit%/Cover preview, and fire (animating `shoot` → water stream → `fx_splash` → `soaked` sit-down at 0 dryness).
- [ ] Rival AI moves each living rival unit toward cover/range and shoots with paced 300–450ms visual beats before returning control to Player Turn.

**Verification:**
- [ ] Tests pass: `npm test -- tests/ai.test.ts`
- [ ] Build succeeds: `npm run typecheck && npm run lint`
- [ ] Manual check: Play through multiple turns on `/` verifying Y-sort behind umbrellas/lifeguard chairs, shallow water ripple animation, splash FX, and both rival units acting cleanly.

**Dependencies:** Task 4, Task 8, Task 9

**Files likely touched:**
- `src/game/renderer.ts`
- `src/game/ai.ts`
- `src/main.ts`
- `tests/ai.test.ts`

**Estimated scope:** Medium (4 files)

---

## Task 11: Build 90s JA 2-portrait bottom HUD, Mission Debrief and production build isolation

**Description:** Implement the 90s JA-style bottom tactical command bar (`src/game/hud.ts`) featuring side-by-side clickable portraits for both hired allies (`Tab` or click to switch), active merc AP pips, weapon label, combat ticker, and `[ MOVE ] / [ SHOOT ] / [ CROUCH/STAND ] / [ END TURN ]` controls, plus the Mission Debrief modal (`REMATCH` / `HIRE NEW SQUAD`) and automated production build isolation test (`tests/buildIsolation.test.ts`).

**Acceptance criteria:**
- [ ] Bottom JA HUD displays both hired allies' framed portraits, Dryness/AP bars, active highlight, and working Move / Shoot / Crouch-Stand / End Turn buttons plus `Tab` / `C` / `Space` / `Esc` shortcuts.
- [ ] Reaching 2v2 Victory or Defeat opens the Mission Debrief overlay with match stats and working `[ REMATCH ]` (same 2v2 squads) and `[ HIRE NEW SQUAD ]` (back to 4-merc hire screen) actions.
- [ ] `npm run build` succeeds and `tests/buildIsolation.test.ts` confirms `dist/` contains `index.html` and `assets/active/` while excluding `viewer.html` and `assets/candidates/`.

**Verification:**
- [ ] Tests pass: `npm test`
- [ ] Build succeeds: `npm run typecheck && npm run lint && npm run build`
- [ ] Manual check: Run `npm run preview`, play 1 complete 2vs2 match end-to-end (Hire → Battle → Rematch → Hire New Squad), and verify `/viewer.html` is NOT served in production preview.

**Dependencies:** Task 10

**Files likely touched:**
- `src/game/hud.ts`
- `src/main.ts`
- `src/styles.css`
- `tests/buildIsolation.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: Complete (V1 Ship Gate)
- [ ] `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build` all pass with zero warnings/errors
- [ ] `dist/` strictly excludes `viewer.html` and `assets/candidates/`
- [ ] Real Nano Banana 3 & GPT Image assets dropped into `assets/raw/`, processed via `npm run assets:process`, verified in `/viewer.html`, and selected via `assets/selection.json`
- [ ] Complete playable web demo verified end-to-end in browser
