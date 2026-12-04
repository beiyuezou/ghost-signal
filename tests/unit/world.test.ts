import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { makeCtx } from '../../src/sim/ctx';
import { startCollapse, stepCollapse } from '../../src/sim/hazards/collapse';
import { stepFire, windFactor } from '../../src/sim/hazards/fire';
import { stepSmoke } from '../../src/sim/hazards/smoke';
import { createRng, deriveSeed } from '../../src/sim/rng';
import { createWorld } from '../../src/sim/init';
import { generateCity } from '../../src/sim/world/cityGen';
import { updateNoFly } from '../../src/sim/world/sectors';
import { SectorKind } from '../../src/sim/types';
import { isBlocked, segmentFree, traverseSegment } from '../../src/sim/world/voxelGrid';
import { testLevel } from '../helpers';

describe('rng', () => {
  it('is deterministic and in range', () => {
    const a = createRng(42);
    const b = createRng(42);
    for (let i = 0; i < 1000; i++) {
      const x = a.next();
      expect(x).toBe(b.next());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
    const r = createRng(7);
    for (let i = 0; i < 500; i++) {
      const v = r.int(3, 5);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(5);
    }
    expect(deriveSeed(1, 2)).toBe(deriveSeed(1, 2));
    expect(deriveSeed(1, 2)).not.toBe(deriveSeed(1, 3));
  });
});

describe('city generation (R1)', () => {
  const cfg = getLevel('level1');
  it('R1.1 roads, buildings 3–30 floors, parks and a river', () => {
    const { city } = generateCity(123, cfg);
    expect(city.sectorKinds.filter((k) => k === SectorKind.ROAD).length).toBeGreaterThan(50);
    expect(city.sectorKinds.some((k) => k === SectorKind.RIVER)).toBe(true);
    expect(city.sectorKinds.some((k) => k === SectorKind.PARK)).toBe(true);
    for (const b of city.buildings) {
      expect(b.floors).toBeGreaterThanOrEqual(3);
      expect(b.floors).toBeLessThanOrEqual(30);
    }
  });
  it('R1.2 same seed gives identical city', () => {
    expect(generateCity(99, cfg)).toEqual(generateCity(99, cfg));
    expect(generateCity(99, cfg).city.buildings).not.toEqual(generateCity(100, cfg).city.buildings);
  });
  it('R1.3 damaged ratio within configured range', () => {
    for (const lvl of ['level1', 'level2', 'level3']) {
      const c = getLevel(lvl);
      const { city, damage } = generateCity(555, c);
      const ratio = damage.filter((d) => d > 0).length / city.buildings.length;
      expect(ratio).toBeGreaterThanOrEqual(c.collapseRatio[0] - 0.02);
      expect(ratio).toBeLessThanOrEqual(c.collapseRatio[1] + 0.02);
    }
  });
});

describe('voxel traversal', () => {
  it('segmentFree detects buildings', () => {
    const { state } = createWorld(5, testLevel());
    const b = state.city.buildings.find((x) => state.buildingDamage[x.idx] === 0 && x.height >= 12);
    expect(b).toBeDefined();
    if (!b) return;
    const cx = b.x + b.w / 2;
    const cz = b.z + b.d / 2;
    const x0 = Math.max(1, cx - 15);
    const x1 = Math.min(state.city.size * 10 - 1, cx + 15);
    expect(segmentFree(state.grid, { x: x0, y: 4, z: cz }, { x: x1, y: 4, z: cz })).toBe(false);
    expect(segmentFree(state.grid, { x: x0, y: 115, z: cz }, { x: x1, y: 115, z: cz })).toBe(true);
    let n = 0;
    traverseSegment({ x: 1, y: 3, z: 1 }, { x: 9, y: 3, z: 1 }, () => {
      n++;
      return true;
    });
    expect(n).toBe(5);
  });
});

describe('hazards (R2)', () => {
  it('R2.1 fire spreads faster downwind', () => {
    let down = 0;
    let up = 0;
    for (let seed = 0; seed < 30; seed++) {
      const { state } = createWorld(seed, testLevel({ initialFires: 0, fireSpread: 0.05 }));
      state.wind = { dir: 0, speed: 10 }; // blowing toward +x
      const n = state.city.size;
      const centre = Math.floor(n / 2) * n + Math.floor(n / 2);
      state.fire[centre] = 1;
      state.fuel[centre] = 1;
      state.fuel[centre + 1] = 1;
      state.fuel[centre - 1] = 1;
      state.city.flammability[centre + 1] = 1;
      state.city.flammability[centre - 1] = 1;
      const c = makeCtx(state);
      for (let t = 0; t < 40; t++) {
        stepFire(c);
        state.tick++;
      }
      if ((state.fire[centre + 1] as number) > 0) down++;
      if ((state.fire[centre - 1] as number) > 0) up++;
    }
    expect(down).toBeGreaterThan(up);
    expect(windFactor(0, 10, 1, 0)).toBeGreaterThan(windFactor(0, 10, -1, 0));
  });
  it('burning sectors become no-fly up to 30 m above', () => {
    const { state } = createWorld(3, testLevel({ initialFires: 0 }));
    const s = 30;
    state.fire[s] = 0.9;
    updateNoFly(state);
    expect(state.grid.noFlyTop[s]).toBeGreaterThanOrEqual(15);
  });
  it('R2.3 smoke drifts downwind', () => {
    const { state } = createWorld(3, testLevel({ initialFires: 0 }));
    const n = state.city.size;
    const centre = 5 * n + 5;
    state.wind = { dir: 0, speed: 6 };
    state.fire[centre] = 1;
    for (let i = 0; i < 100; i++) stepSmoke(state);
    expect(state.smoke[centre + 2] as number).toBeGreaterThan(state.smoke[centre - 2] as number);
  });
  it('R2.2 collapse countdown is no-fly, then the building turns to rubble', () => {
    const { state } = createWorld(8, testLevel({ initialFires: 0 }));
    const b = state.city.buildings.find((x) => state.buildingDamage[x.idx] === 0 && x.height >= 15);
    expect(b).toBeDefined();
    if (!b) return;
    const c = makeCtx(state);
    startCollapse(c, b, 10);
    updateNoFly(state);
    expect(state.grid.noFlyTop[b.sector]).toBeGreaterThan(Math.ceil(b.height / 2));
    const cx = Math.floor((b.x + b.w / 2) / 2);
    const cz = Math.floor((b.z + b.d / 2) / 2);
    expect(isBlocked(state.grid, cx, Math.floor(b.height / 2) - 1, cz)).toBe(true);
    state.tick += 10;
    stepCollapse(c);
    updateNoFly(state);
    expect(state.buildingDamage[b.idx]).toBe(2);
    expect(state.grid.solid[cz * state.grid.nx + cx]).toBeLessThan(Math.ceil(b.height / 2));
  });
});
