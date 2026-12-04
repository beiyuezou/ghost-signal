/** Task 7.3: auto-mode balance across 50 seeds per level — mean rescue rate must sit in 40–85%. */
import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { runHeadless } from '../../src/sim/headless';
import { rescueRate } from '../../src/sim/scoring';

const SEEDS = Number(process.env.BALANCE_SEEDS ?? 50);

describe('balance (auto mode, headless)', () => {
  for (const id of ['level1', 'level2', 'level3']) {
    it(`${id}: mean rescue rate across ${SEEDS} seeds is within 40%–85%`, () => {
      const cfg = getLevel(id);
      const rates: number[] = [];
      for (let i = 0; i < SEEDS; i++) rates.push(rescueRate(runHeadless(cfg, 1000 + i * 7919).state.score));
      const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
      const inBand = rates.filter((r) => r >= 0.4 && r <= 0.85).length / rates.length;
      console.log(`${id} mean=${mean.toFixed(3)} min=${Math.min(...rates).toFixed(2)} max=${Math.max(...rates).toFixed(2)} inBand=${(inBand * 100).toFixed(0)}%`);
      expect(mean).toBeGreaterThanOrEqual(0.4);
      expect(mean).toBeLessThanOrEqual(0.85);
    }, 900_000);
  }
});
