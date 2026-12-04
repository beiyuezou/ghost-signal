import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { escapeClimb, returnNeed } from '../../src/sim/drones/battery';
import { autoRate, FAIR_MIN_RATE, fairnessApplies, resolveFairVariant } from '../../src/sim/fairness';
import { createWorld } from '../../src/sim/init';
import { testLevel } from '../helpers';

describe('fairness check (R1.5)', () => {
  it('variant 0 is the original city; other variants are different but deterministic', () => {
    const cfg = testLevel();
    const a = createWorld(5, cfg).state;
    const b = createWorld(5, cfg, 0).state;
    const c = createWorld(5, cfg, 3).state;
    const d = createWorld(5, cfg, 3).state;
    expect(a.city).toEqual(b.city);
    expect(c.city).toEqual(d.city);
    expect(c.city.buildings).not.toEqual(a.city.buildings);
    expect(c.variant).toBe(3);
  });

  it('picks the first variant whose auto-mode rescue rate is ≥ 25%, deterministically', () => {
    const cfg = testLevel({ durationTicks: 600 });
    for (const seed of [1, 2, 3, 4]) {
      const r = resolveFairVariant(cfg, seed);
      expect(resolveFairVariant(cfg, seed)).toEqual(r);
      const k = r.tried.findIndex((x) => x >= FAIR_MIN_RATE);
      if (k >= 0) {
        expect(r.variant).toBe(k);
        expect(autoRate(cfg, seed, r.variant)).toBeGreaterThanOrEqual(FAIR_MIN_RATE);
      } else {
        expect(r.tried[r.variant]).toBe(Math.max(...r.tried));
      }
    }
  });

  it('a seed below 25% is rerolled to a fair variant', () => {
    const cfg = testLevel({ durationTicks: 600 });
    const r = resolveFairVariant(cfg, 3); // variant 0 rescues 15 %
    expect(r.tried[0]).toBeLessThan(FAIR_MIN_RATE);
    expect(r.variant).toBeGreaterThan(0);
    expect(r.rate).toBeGreaterThanOrEqual(FAIR_MIN_RATE);
  });

  it('level 3 seed 56433 (4 % before the fixes) is now fair', () => {
    const cfg = getLevel('level3');
    const r = resolveFairVariant(cfg, 56433);
    expect(r.rate).toBeGreaterThanOrEqual(FAIR_MIN_RATE);
  });

  it('tutorial and endless are exempt', () => {
    expect(fairnessApplies(getLevel('tutorial'))).toBe(false);
    expect(fairnessApplies(getLevel('endless'))).toBe(false);
    expect(fairnessApplies(getLevel('level1'))).toBe(true);
  });
});

describe('hazard-aware return battery', () => {
  it('a drone inside a no-fly column needs extra battery to climb out', () => {
    const { state } = createWorld(3, testLevel({ initialFires: 0 }));
    const d = state.drones[0];
    if (!d) throw new Error('setup');
    const sector = 5 * state.city.size + 5;
    d.pos = { x: 55, y: 6, z: 55 };
    const before = returnNeed(d, state.grid);
    expect(escapeClimb(d, state.grid)).toBe(0);
    state.grid.noFlyTop[sector] = 20;
    expect(escapeClimb(d, state.grid)).toBeGreaterThan(30);
    expect(returnNeed(d, state.grid)).toBeGreaterThan(before);
  });
});
