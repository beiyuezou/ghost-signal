# GHOST SIGNAL · 3D 灾后救援指挥台

> 模拟演练 · 非真实灾情 — every SOS, disaster and person in this game is simulated.

Halloween night, a city just hit by an earthquake, power out. You command a drone fleet with **CREW**, a four-agent
dispatch AI (Triage · Dispatcher · Navigator · Watchdog). The CRT radar finds SOS calls, some of them ghosts. You check
them with thermal imaging or scouts, accept or override CREW's plans, and get people out before dawn (06:00).
Every decision goes into the **Black Box**, which you can scrub, replay, export and import.

## Run

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # static site in dist/ (relative paths, host anywhere)
npm run preview
```
Desktop Chrome / Edge / Firefox / Safari. Mobile shows a "please use a desktop browser" page.

## How to play

| | |
|---|---|
| Radar (top right) | Sweeps every 4 s. Signals only appear when swept; stale contacts fade. Click a blip to fly the camera there. |
| Signals (left) | Priority score and CREW's reasons. Select one to raise/lower/lock priority, mark it as a suspected ghost, or run a thermal scan. |
| Thermal `T` / Night vision `N` | Each runs 20 s, then needs a 10 s cooldown. In thermal mode, click the ground: anything within 40 m (20 m in smoke) is revealed as real or ghost. |
| CREW plan (top) | Auto mode executes after 3 s; manual mode waits for `Enter`. Cancel any line with ×. |
| Fleet (right) | Drag a drone onto a signal or mission card to reassign it. Invalid orders are rejected with a reason. Recall `R`, reconnect `C`, follow `F`. |
| Time | `Space` pause (orders still accepted), `1` `2` `3` = 1× 2× 4×, `M` auto/manual |
| Scene `E` / `Y` | `E` cycles the time of day (auto · dawn · day · dusk · night), `Y` cycles the season. The **环境 / Scene** button in the top bar opens scenic presets (Halloween night, cherry blossom day, summer sky, fireflies, autumn dusk, first snow, snowy night). Auto follows the game clock from midnight to dawn. Scenery is visual only: it never changes the simulation, score or replays. |
| Drive `P` | Take over any drone or a ground unit: **on foot** (climbs low rubble, carries 1), **bike** (fast, 3 medkits) or **rescue car** (roads, 6 medkits, carries 3). `W`/`S` faster / slower, `A`/`D` steer, `Shift` sprint, `X` stop, `Q`/`Z` drone up / down, `E` act on the nearest signal (verify, deliver medkits, pick up injured), `Tab` next vehicle, `V` chase / overview camera, mouse wheel zoom. Back at base, passengers unload (rescued) and medkits refill. `P` again hands the vehicle back to CREW. |
| Abort `Backspace` | Pauses the game with a resume card; nothing is lost. |
| Black box `B` | Filter by source/type. While paused or after the debrief, drag the timeline to replay any moment. |

Missions (main menu, right): **限时核实 / Race to verify** (bike), **生命补给 / Lifeline** (car), **伤员转运 / Evacuation** (car). Only what you do yourself counts; stars depend on how fast you finish.

Interface style: **首尔 · 玻璃 / Seoul glass** (default: frosted cards, Pretendard, soft palette) or **复古 CRT / Retro CRT** (the original green terminal). Switch on the main menu (top right) or in Settings.

Score = rescued × 100 + remaining-vitality bonus − crashed drones × 150 − missions wasted on ghosts × 30.
A rescue rate ≥ 60 % unlocks the next level. All keys can be rebound in Settings (`H` shows the list).

## Architecture

```
React HUD ──Command──▶ GameController (10 Hz fixed step, 1/2/4×, command queue, checkpoints, replay)
   ▲ Zustand snapshot           │ step(state, commands, navResults) → { state, events }
Three.js renderer (read-only) ◀─┤ pure TS sim: city · hazards · signals · victims · CREW · Black Box
                                ▲ path requests, applied at request tick + 2 (sync fallback)
                     Navigator Web Worker (3D A*)
```
- The sim is deterministic: seeded mulberry32 RNG in state, no clocks, no `Math.random` (ESLint-enforced).
- Piloting is part of the sim: the keyboard state is recorded as a `PILOT_INPUT` command only when it changes, applied every tick, so piloted games replay and verify like any other (`src/sim/pilot/`). Headings are unit vectors, rotated without trig.
- A replay is rebuilt from the seed plus the player commands in the log. The worker and the synchronous
  fallback run the same planner on the same snapshot, so a live game and its replay produce identical hashes.
  The E2E suite checks this end to end.
- All 3D assets, textures and audio are procedural. Rendering: PBR instanced buildings with procedural windows and
  roof detail, rubble, instanced trees per season, physical sky (Preetham) with a PMREM environment map, sun/moon
  shadows (medium/high quality), height fog and aerial perspective, sodium street-lamp pools at night, weather
  particles (petals, fireflies, leaves, snow), GPU fire/smoke, up to 8 fire lights, MSAA HalfFloat post chain
  (bloom → night vision / thermal → glitch → optional CRT).
- `src/render/envModel.ts` turns time + season into sun, palette and weather with pure numbers (unit-tested).
  Colours were tuned against freely licensed reference photos in `refs/` (attribution in `refs/CREDITS.md`, not shipped).

Specs live in `.kiro/specs/ghost-signal/` (requirements, design, tasks, open questions). Steering is in
`.kiro/steering/` and hooks in `.kiro/hooks/`.

## Quality gates

```bash
npm run test        # unit + 12 property tests (200 runs each) + headless full levels
npm run typecheck
npm run lint
npm run e2e         # Playwright: driving / abort / drone / mission, UI theme switch, scene panel/presets/hotkeys, tutorial, level 1 → debrief → export → import → verified replay, settings, HUD @1280×800 & 1920×1080, perf
npm run balance     # 100 seeds × 3 levels after the fairness check: worst seed ≥ 25 %, mean within 40–85 %
npm run size        # initial gzip payload ≤ 2.5 MB (currently ≈ 0.48 MB)
```
Test-only URL switches: `?e2e=1&turbo=N` (N ticks per frame + read-only `window.__gs`), `?force=mobile|nowebgl|desktop`.
Screenshot switches: `?hud=0` hides the HUD, `?cam=hero` starts on a low drone shot from the base.

## Balance (auto mode, 100 seeds per level, `npm run balance`)

| Level | Min | P10 | Mean | Seeds rerolled by the fairness check |
|---|---|---|---|---|
| 1 停电 | 28.0 % | 64.5 % | 74.0 % | 0 |
| 2 余震 | 43.6 % | 60.3 % | 70.1 % | 0 |
| 3 零点 | 29.2 % | 53.7 % | 67.2 % | 0 |

Every non-tutorial, non-endless seed goes through the fairness check (R1.5). If CREW alone rescues < 25 %, the next
city variant for that seed is used. After the Lifter fixes described in `design.md` §5.5.1, none of these 300 seeds
needed a reroll. The check stays in place as a guarantee.

## Requirement traceability

| Req | Covered by |
|---|---|
| R1.1–R1.3 | `tests/unit/world.test.ts` (city generation) |
| R1.4 / P6 | `tests/property/pure.test.ts` P6 |
| R1.5 fairness | `tests/unit/fairness.test.ts`; `tests/balance/balance.test.ts` (100 seeds per level) |
| R11.5 hold abort / escape battery | `tests/unit/fairness.test.ts` |
| R2.1–R2.3 | `world.test.ts` hazards (wind spread, no-fly, smoke drift, collapse) |
| R2.4 | `signals.test.ts` victims 3× decay |
| R3.1–R3.4, R10.3 | `signals.test.ts` (fields, ghost ratio, radar gating, thermal 40 m / smoke 20 m) |
| R4.1–R4.3 / P7 | `crew.test.ts` Triage; `pure.test.ts` P7 |
| R5.2–R5.5 / P3, P10 | `crew.test.ts` Dispatcher; `invariants.test.ts` P3, P10 |
| R6.1–R6.3 / P4, P5 | `crew.test.ts` Navigator (≤ 30 ms, replan within 2 ticks); `invariants.test.ts` P4, P5 |
| R6.4, R20.2 | `navWorkerClient.ts` heartbeat/restart; E2E replay verification with the live worker |
| R7, R9, R14.1, R8.1–R8.2 | `tests/e2e/hud.spec.ts` (layout, pause, queued orders, speed, inspect, follow) |
| R11.1, R11.3 | `signals.test.ts` faults + Watchdog |
| R12.1–R12.5 / P2, P9, P11, P12 | `blackbox.test.ts`; `determinism.test.ts`; `pure.test.ts`; E2E export→import |
| R13.1–R13.4 | `blackbox.test.ts` scoring; `fullLevel.test.ts`; E2E debrief |
| R14.2–R14.3, R18 | E2E settings persistence + rebinding; `persistence.test.ts` (migration, corruption reset, 10 replays) |
| R16.1–R16.2 | `tests/e2e/perf.spec.ts` (draw calls ≈ 72 ≤ 200); `npm run size` |
| R17.1–R17.4 | E2E photosensitivity warning + reduce flashing; CSS `prefers-reduced-motion`; shape glyphs per state/kind; rem-based UI scale |
| R19 | E2E tutorial walk-through; `fullLevel.test.ts` tutorial |
| R20.1, R20.3 | E2E `?force=nowebgl`; zero console errors asserted in E2E; `ErrorBoundary` |
| P1, P8 | `determinism.test.ts`, `invariants.test.ts` |

Not verifiable in CI: the 60 FPS / 30 FPS targets (R16) need real GPUs. CI renders with software WebGL at about
3 FPS. Run `npx playwright test tests/e2e/perf.spec.ts` on target hardware.
