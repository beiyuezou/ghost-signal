# Structure
- Follow design §5.2: `src/sim` (pure), `src/workers`, `src/render` (+ `post/`), `src/ui` (hud, menus, radar, blackbox, tutorial), `src/audio`, `src/state`, `src/persistence`, `src/config/levels/*.json`, `tests/{unit,property,integration,balance,e2e}`.
- One main responsibility per file; keep files under 400 lines.
