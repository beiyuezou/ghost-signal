/**
 * Task 7.3 + R1.5: auto-mode balance over 100 seeds per level, after the fairness check.
 * Requirements: worst seed ≥ 25 %, mean within 40–85 %.
 * `BALANCE_LEVEL=level3` runs one level; `BALANCE_SEEDS=N` changes the seed count.
 */
import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { autoRate, FAIR_MIN_RATE, resolveFairVariant } from '../../src/sim/fairness';

const SEEDS = Number(process.env.BALANCE_SEEDS ?? 100);
const LEVELS = (process.env.BALANCE_LEVEL ?? 'level1,level2,level3').split(',');

const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)] as number;

describe('balance (auto mode, headless, after fairness check)', () => {
  for (const id of LEVELS) {
    it(`${id}: ${SEEDS} seeds — min ≥ 25 %, mean within 40–85 %`, () => {
      const cfg = getLevel(id);
      const rates: number[] = [];
      const rawRates: number[] = [];
      const rerolled: string[] = [];
      for (let i = 0; i < SEEDS; i++) {
        const seed = 1000 + i * 7919;
        const r = resolveFairVariant(cfg, seed);
        rates.push(r.rate);
        rawRates.push(r.tried[0] as number);
        if (r.variant > 0) rerolled.push(`${seed}: ${r.tried.map((x) => `${Math.round(x * 100)}%`).join(' → ')}`);
      }
      // the reported rate is a real replay of the chosen city, not a cached number
      for (let i = 0; i < 3; i++) {
        const seed = 1000 + i * 7919;
        expect(autoRate(cfg, seed, resolveFairVariant(cfg, seed).variant)).toBe(rates[i]);
      }
      const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
      const rawMean = rawRates.reduce((a, b) => a + b, 0) / rawRates.length;
      console.log(
        `${id} n=${SEEDS} min=${(Math.min(...rates) * 100).toFixed(1)}% P10=${(pct(rates, 0.1) * 100).toFixed(1)}% mean=${(mean * 100).toFixed(1)}% max=${(Math.max(...rates) * 100).toFixed(1)}%` +
          ` | before check: min=${(Math.min(...rawRates) * 100).toFixed(1)}% mean=${(rawMean * 100).toFixed(1)}% | rerolled ${rerolled.length}${rerolled.length ? ` [${rerolled.join('; ')}]` : ''}`,
      );
      expect(Math.min(...rates)).toBeGreaterThanOrEqual(FAIR_MIN_RATE);
      expect(mean).toBeGreaterThanOrEqual(0.4);
      expect(mean).toBeLessThanOrEqual(0.85);
    }, 1_500_000);
  }
});
