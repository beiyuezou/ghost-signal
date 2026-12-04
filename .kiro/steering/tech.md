# Tech
- TypeScript strict, no `any`. In `src/sim/**`: no `Math.random`, `Date.now`, `performance.now`, DOM, Three.js or React (ESLint enforces this).
- The renderer never mutates simulation state; all changes go through `Command` → `step()`.
- New logic needs unit tests; anything touching an invariant (P1–P12) needs a fast-check property test (≥ 200 runs).
- Navigator results must be applied at `requestTick + 2` with a synchronous fallback, never "whenever the worker answers".
