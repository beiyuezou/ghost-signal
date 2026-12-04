# §9 开放问题与默认假设（需求分析补充）— ✅ 全部已解决

> **状态：已解决（2026-12-04）。** 下表 14 项默认决定全部被接受，已作为 D1–D14 写入 `requirements.md` §5，并修订了 R1.5、R5.5、R8.1、R10.2、R10.3、R11.5、R13.1、R13.2、R16.3、R20.2。本文件仅作历史记录。

Locked decisions (§1.6) were not changed. Items below are ambiguities found during analysis and the default chosen.

| # | Issue | Default taken (accepted) |
|---|---|---|
| 1 | Language | zh default + en toggle; strings in `src/i18n/` |
| 2 | R10.3 "热成像 40 m 内" has no anchor point | Player clicks a ground point in thermal mode; signals within 40 m (20 m in smoke) of it are revealed. Heat blobs only render inside that reticle, so ghosts aren't visible from afar |
| 3 | §1.2 says night vision shows heat sources, but that would reveal ghosts for free | Night vision amplifies light and shows victims of *confirmed* signals only |
| 4 | R16.3 "低画质关闭后处理" vs NV/thermal being gameplay | Low quality drops bloom/CRT/glitch/shadows; the NV/thermal pass stays because it is a sensor |
| 5 | R20.2 says log worker restarts in the black box, but R12.4 requires replay purely from seed + events | Restarts are SYSTEM notes shown in the terminal, kept outside the deterministic event stream |
| 6 | R8.1 orders while paused | Orders are validated immediately and queued; they apply on the next tick |
| 7 | Command union cannot assign a drone to a signal without a mission card (R5.5) | Added `DISPATCH {droneId, signalId, type}` |
| 8 | When does a victim count as rescued | At Lifter pickup (EXTRACT completes) |
| 9 | SEARCH semantics | Scout localises a confirmed signal whose error radius > 15 m (thermal confirms but doesn't localise) |
| 10 | §7.3 "救出率在 40%–85%" — per seed or mean | Mean per level over 50 seeds (`tests/balance`) |
| 11 | Balance numbers | Lifter payload 1; L1 fleet S3/C2/L1 as in R5.1's example; L2/L3 two Lifters |
| 12 | 60 FPS on integrated GPU / ≥30 FPS low | Not measurable in the CI sandbox (software WebGL ≈ 3 FPS). Draw calls (≈72) and bundle (0.38 MB gzip) are verified; FPS must be checked on real hardware with `tests/e2e/perf.spec.ts` |
| 13 | Deployment target | Any static host: `npm run build` → `dist/` (relative base path) |
| 14 | Endless end condition | Ends when 12 people are lost (or the fleet is destroyed) |
