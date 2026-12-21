# GHOST SIGNAL · Tasks（spec 第 6 节）

Gate after every wave: `npm run test && npm run typecheck && npm run lint && npm run e2e`.

### Wave 1：基础
- [x] 1.1 Vite + TS strict + ESLint + Prettier + Vitest + Playwright + fast-check; scripts dev/build/test/typecheck/lint/e2e
- [x] 1.2 `sim/rng.ts`, `sim/types.ts`, `blackbox/eventLog.ts` + P9, P12
- [x] 1.3 Level config schema + tutorial, 3 levels, endless; validated at startup (`config/levels.ts`)

### Wave 2：世界
- [x] 2.1 City generation + voxel grid + reachability (P6, R1)
- [x] 2.2 Fire, smoke, collapse, aftershock (R2)
- [x] 2.3 SOS signals + victims + ghosts (R3)

### Wave 3：CREW
- [x] 3.1 Triage score + reasons (R4, P7)
- [x] 3.2 Navigator worker: 3D A*, deconfliction, smoothing (R6, P4, P5)
- [x] 3.3 Dispatcher Hungarian assignment (R5, P3, P10)
- [x] 3.4 Drone motion, battery, faults + Watchdog (R11.1, R11.3)
- [x] 3.5 `step.ts` + headless full-level integration + P1, P2, P8, P11

### Wave 4：渲染
- [x] 4.1 Scene, instanced city, camera controls, interpolation (R7, R16.1)
- [x] 4.2 Drones, routes, hazards, rescue FX
- [x] 4.3 Night vision, thermal, CRT, glitch (R10, R11.2)
- [x] 4.4 Quality tiers + low-FPS hint (R16.3, R16.4)

### Wave 5：HUD 与交互
- [x] 5.1 HUD layout, signal list, fleet, drag-to-reassign (R5.5, R14)
- [x] 5.2 CRT radar (R9)
- [x] 5.3 Black box terminal, filters, timeline replay, import/export (R12)
- [x] 5.4 Time control, mode switch, shortcuts + rebinding (R8, R14.2)

### Wave 6：完整体验
- [x] 6.1 Menus, pause, settings, debrief, unlocks, scoring (R13, R14.3)
- [x] 6.2 Procedural audio (R15)
- [x] 6.3 IndexedDB saves + migration (R18)
- [x] 6.4 Tutorial (R19)
- [x] 6.5 Photosensitivity warning, reduce flashing, reduced motion, colour-blind shapes, UI scale (R17)

### Wave 7：打磨与发布
- [x] 7.1 Error handling + WebGL fallback (R20)
- [x] 7.2 Performance + bundle size (`npm run size`, perf spec)
- [x] 7.3 E2E, visual checks, balance (100 seeds per level after 7.5: mean L1 74.0 %, L2 70.1 %, L3 67.2 %; min 28.0 / 43.6 / 29.2 %)
- [x] 7.5 Fairness check (R1.5): auto-mode simulation per seed, reroll < 25 %; root-cause fixes for Lifter losses; 100-seed balance (min/P10/mean)
- [x] 7.6 GitHub Actions CI: test, typecheck, lint, build on every push
- [x] 7.4 README, production build (`dist/` is a static site). Deployment: any static host (D13).
- [x] 8.1 Visual overhaul + environment (R21): PBR city, physical sky, shadows, fog, seasons, weather, presets, E/Y hotkeys, settings v2, reference-photo tuning, unit + E2E tests
- [x] 8.2 Seoul glass UI theme (R22), CRT kept as a switchable theme, theme unit + E2E tests
- [x] 8.3 Piloting (R23): drones + walker / bike / car, WASD physics in the sim, chase camera, pilot HUD, abort, mission mode, unit + property + E2E tests
