# GHOST SIGNAL · Design（spec 第 5 节 + 实现说明）

## 5.1 架构
```
UI (React HUD over canvas) ──Command──▶ GameController (10 Hz fixed step, speed, queue, replay)
        ▲ Zustand snapshot                    │ step(state, commands, navResults)
Renderer (Three.js, read-only) ◀─WorldState── Sim core (pure TS: world, hazards, signals, victims, CREW, Black Box)
                                              ▲ path requests/results (tagged with tick)
                                   Navigator Worker (3D A*) — results applied at request tick + 2
```
- `step` never reads clocks or `Math.random` (enforced by ESLint rules on `src/sim/**`).
- Worker results are applied at the deterministic tick `requestTick + 2`; if absent, the sim runs the
  *same* `planPath` synchronously on the *same* snapshot, so worker timing cannot change outcomes.
- Renderer reads immutable snapshots; every mutation goes through a `Command`.

## 5.2 目录
See `.kiro/steering/structure.md`. Key modules: `src/sim/{rng,types,step,init,commands,scoring,hash,headless}.ts`,
`src/sim/{world,hazards,signals,drones,crew,blackbox}/`, `src/workers/navigator.worker.ts`, `src/render/`, `src/ui/`,
`src/audio/`, `src/state/store.ts`, `src/persistence/db.ts`, `src/config/levels/*.json`.

## 5.3 数据类型
Implemented in `src/sim/types.ts` (superset of the spec types: e.g. `SosSignal.peopleEstimate`, `Drone.cruiseLayer`,
`NavRequest`, `Alert`). The Command union adds `DISPATCH {droneId, signalId, type}` so a dragged drone can be
assigned to a signal that has no mission card yet (R5.5).

## 5.4 主循环
Order per tick: commands → wind/fire/smoke/aftershock/collapse/no-fly → radar → victims → signal lifecycle →
mission upkeep → faults → drone motion → Triage → Dispatcher → Navigator apply/replan → Watchdog → score → end check.
Rendering interpolates between the previous and current snapshot with `alpha = acc / 100 ms`; at most `speed`
ticks per frame (ticks are never dropped).

## 5.5 城市生成
Grid roads (spacing 3–5 sectors) + a meandering avenue + a 2-wide river with bridges; 1/2/4 buildings per block,
height from radial zoning noise; damage ratio drawn from the level range. Voxel grid is a column heightfield
(`solid`, 2 m layers up to 120 m) plus per-sector no-fly ceilings. R1.4: A* from the base pad to each victim's
extraction point; up to 20 re-placements, then a seed offset.

### 5.5.1 Fairness check (R1.5)
`sim/fairness.ts`: for levels with a fixed duration, simulate variant 0, 1, … of the city headlessly in AUTO mode
(no player input) and keep the first with rescue rate ≥ 25 % (max 8; otherwise the best). Variant 0 is the seed's
original city; variant v > 0 derives its city seed with `deriveSeed(seed, 0xfa17 + v)`. `WorldState.variant` and
`ReplayFile.variant` (default 0 for older files) record the choice, so replays never re-run the check. In the browser
the check runs in `workers/fairness.worker.ts` behind the loading screen and is cached per (level, seed).

Root cause of the 4 % seed (level 3, seed 56433): both Lifters crashed on battery by T+2:40, after which nobody could
be extracted (4 / 91 rescued). A Lifter descended to an extraction point, fire grew underneath, and it held position
inside the new no-fly column for ~25 s (3× hover drain) while the planner kept failing; the escape climb over the
30 m fire ceiling then exhausted the battery on the way home. Seed 301922 (19 %) lost both Lifters the same way plus a
32-point battery-drop fault on a long return leg. Fixes: Watchdog aborts holds inside hazards or longer than 6 s
(`HOLD_ABORT`), return-battery estimates include the escape climb, and the battery-drop fault is 10–20 % (was 15–30 %).

## 5.6 Triage
Exact formula from the spec (`priorityScore` in `crew/triage.ts`), path cost = `estimateCost` from the nearest
available drone. Reasons are structured codes rendered in zh/en. Ghost credibility ~U(0.30, 0.85) overlaps real
~U(0.35, 0.95). Black-box entries are written on first score and on changes ≥ 10 points.

## 5.7 Dispatcher
Candidate tasks per signal: VERIFY (credibility < 0.5, unlocated, or suspected ghost) → SEARCH (confirmed but
error radius > 15 m) → DELIVER + EXTRACT. Benefit = base(priority) × success(smoke) − 0.25 × ETA, +6 hysteresis
for the currently proposed pair; infeasible pairs (type, battery round trip × 1.2, no-fly goal, comms lag) are
excluded; Hungarian assignment with dummy "stay idle" columns. Runs every 5 ticks; AUTO activates after 30 ticks.

## 5.8 Navigator
3D A* with 10-neighbourhood, octile+vertical admissible heuristic, climb cost, hazard-proximity cost, cruise-layer
pull (each drone has its own cruise layer). Path smoothing by string pulling with exact 3D DDA line checks.
Deconfliction: per-tick voxel reservation in drone-ID order (lower priority waits; after 12 ticks climbs a layer
and replans). Escape climb when a drone's own voxel becomes no-fly.

## 5.9 灾害
Fire CA (growth, fuel burn, 4-neighbour spread × wind × flammability); no-fly 30 m above burning sectors' tallest
solid; collapse countdown 50–150 ticks → rubble heightfield, 50 % chance of a new signal; aftershocks per level
cadence with camera shake (suppressed by reduced motion / reduce flashing).

## 5.10 渲染
Instanced buildings with procedural windows and collapse-warning bands, instanced rubble, ground scorch/fire glow
texture, river shader, sky dome with moon/stars/clouds, fire & smoke GPU particles, up to 8 dynamic fire point
lights, instanced no-fly columns, procedural drones with rotors/beams/labels, flowing Catmull-Rom route lines.
Post: Render → Bloom (high) → Night vision | Thermal (heat-layer RT + ironbow) → Glitch → CRT → Output.

### 5.10.1 环境（R21）
`envModel.ts`（纯函数）：time + season + 游戏时钟 → 太阳高度/方位、调色板（雾、半球光、曝光、窗灯、泛光）、天气。
`environment.ts` 管理 Preetham 天空、PMREM 环境贴图（按 `envKey` 缓存）、日/月平行光阴影和天气粒子；
`ground.ts` 绘制地面、空气透视淡出、夜间钠灯光斑；`trees.ts` 按季节实例化树木。
光照与颜色对照 `refs/` 中的参考照片调校（world-taste 方法），代码中以 `refs/...` 注释标明依据。

### 5.10.2 界面主题（R22）
`settings.theme` → `<html data-theme>`。`styles.css` 是 CRT 基础样式；`theme-seoul.css` 的规则全部以
`[data-theme='seoul']` 为前缀覆盖，所以 CRT 不受影响。画布绘制的雷达使用 `src/ui/theme.ts` 的调色板，
首尔风格下跳过 CRT 着色器（`plain`）。Pretendard 以 Latin 子集内置（`scripts/subset-pretendard.sh`，每个字重约 19 KB）。

### 5.10.3 驾驶（R23）
`sim/pilot/pilot.ts`：`stepPilot` 在 `stepDrones` 之后运行。车辆每 tick 分 3 个子步积分，碰撞检测采样车身前后左右四点，被挡住时沿可行轴滑动。
无人机把其他无人机所在体素当作实体，保证 P5。`PilotState.used` 首次接管后才为真，在此之前 units / pilot 不进入哈希。
渲染：`render/unitMesh.ts`（按材质合并几何体，每个单位约 4 次 draw call），`CameraRig.chase` 第三人称跟随（越过沿途屋顶高度），常驻场景的头灯 SpotLight（只改亮度，不触发着色器重编译）。
UI：`ui/pilotKeys.ts` 合成输入（只在变化时发送），`PilotHud`、`VehiclePicker`、`AbortOverlay`；驾驶时黑匣子自动收起，PILOT_INPUT 不在终端显示。

## 5.11–5.13
VT323 + IBM Plex Mono (+ Noto Sans SC subset fallback for CJK), palette per spec. Web Audio synthesis only.
`idb` with stores `kv` (progress, settings), `replays` (last 10), `errors`; progress schema v2 with v1 migration.

## 5.14 Correctness properties
P1–P12 in `tests/property/*.test.ts`, 200 runs each (P7 1000).

## 5.15 测试
Vitest unit/property/integration, `npm run balance` (50 seeds × 3 levels), Playwright E2E incl. 1280×800 and
1920×1080 screenshots, `tests/e2e/perf.spec.ts` (60 s level 3: FPS + draw calls), `npm run size`.

## 5.16 错误处理
ErrorBoundary + window error handlers → 「系统故障」; errors stored locally. Worker heartbeat (1 s), restart after
3 missed pongs, pending requests resent; restarts are recorded as SYSTEM notes in the black-box terminal
(kept outside the deterministic event stream so replays stay identical).
