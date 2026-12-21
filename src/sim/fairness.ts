/**
 * Fairness check (R1.5): a player seed must yield a city that CREW alone (auto mode, no player
 * input) can win at least partly. Variant 0, 1, 2, … of the city are simulated headlessly in order;
 * the first one with a rescue rate ≥ FAIR_MIN_RATE is used. The result depends only on
 * (level, seed), so "retry same seed" and replays always get the same city.
 */
import type { LevelConfig } from '../config/levelSchema';
import { runHeadless } from './headless';
import { rescueRate } from './scoring';

export const FAIR_MIN_RATE = 0.25;
export const MAX_VARIANTS = 8;

export interface FairnessResult {
  variant: number;
  rate: number;
  /** auto-mode rescue rate of every variant that was simulated, in order */
  tried: number[];
}

/** Tutorial and endless are exempt: the tutorial has a fixed seed, endless has no fixed end. */
export function fairnessApplies(cfg: LevelConfig): boolean {
  return !cfg.tutorial && !cfg.endless && !cfg.objective && cfg.durationTicks > 0;
}

export function autoRate(cfg: LevelConfig, seed: number, variant: number): number {
  return rescueRate(runHeadless(cfg, seed, { variant }).state.score);
}

export function resolveFairVariant(cfg: LevelConfig, seed: number): FairnessResult {
  if (!fairnessApplies(cfg)) return { variant: 0, rate: Number.NaN, tried: [] };
  const tried: number[] = [];
  let best = 0;
  for (let v = 0; v < MAX_VARIANTS; v++) {
    const rate = autoRate(cfg, seed, v);
    tried.push(rate);
    if (rate >= FAIR_MIN_RATE) return { variant: v, rate, tried };
    if (rate > (tried[best] as number)) best = v;
  }
  // every variant failed: fall back to the best one rather than loop forever
  return { variant: best, rate: tried[best] as number, tried };
}
