import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MISSION_KIND, SAFETY_MARGIN } from '../../src/sim/drones/drone';
import { pathValidNow } from '../../src/sim/crew/navigatorClient';
import { runHeadless } from '../../src/sim/headless';
import { FINAL, LEGAL } from '../../src/sim/signals/ghost';
import type { WorldState } from '../../src/sim/types';
import { isBlocked, pathVoxels, toVoxel, voxelKey } from '../../src/sim/world/voxelGrid';
import { PROPERTY_RUNS, scheduleArb, seedArb, testLevel } from '../helpers';

const cfg = testLevel();
const run = (seed: number, cmds: Map<number, import('../../src/sim/types').Command[]>) =>
  runHeadless(cfg, seed, { commands: cmds, keepStates: true });

describe('P3 battery safety', () => {
  it('no mission is ever activated with battery < round-trip need × 1.2', () => {
    fc.assert(
      fc.property(seedArb, scheduleArb(300), (seed, cmds) => {
        const r = run(seed, cmds);
        for (const e of r.log.all()) {
          if (e.type !== 'MISSION_ACTIVE') continue;
          const p = e.payload as { battery: number; need: number };
          expect(p.battery + 1e-6).toBeGreaterThanOrEqual(p.need * SAFETY_MARGIN - 0.02);
        }
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P4 no-fly', () => {
  it('every committed path avoids blocked voxels at its commit tick', () => {
    fc.assert(
      fc.property(seedArb, scheduleArb(300), (seed, cmds) => {
        const r = run(seed, cmds);
        for (const s of r.states as WorldState[]) {
          for (const d of s.drones) {
            if (!d.path || d.pathCommittedAt !== s.tick) continue;
            expect(pathValidNow(s, d.path, d.pathEscape)).toBe(true);
            const vox = pathVoxels(d.path.slice(d.pathEscape));
            for (const [x, y, z] of vox) expect(isBlocked(s.grid, x, y, z)).toBe(false);
          }
        }
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P5 no collision', () => {
  it('no two active drones occupy the same voxel on the same tick', () => {
    fc.assert(
      fc.property(seedArb, scheduleArb(300), (seed, cmds) => {
        const r = run(seed, cmds);
        for (const s of r.states as WorldState[]) {
          const seen = new Set<number>();
          for (const d of s.drones) {
            if (d.state === 'LOST') continue;
            const [x, y, z] = toVoxel(d.pos);
            const k = voxelKey(s.grid, x, y, z);
            expect(seen.has(k)).toBe(false);
            seen.add(k);
          }
        }
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P8 signal lifecycle', () => {
  it('signals only follow legal transitions and end in RESOLVED/GHOST/EXPIRED', () => {
    fc.assert(
      fc.property(seedArb, scheduleArb(300), (seed, cmds) => {
        const r = run(seed, cmds);
        const states = r.states as WorldState[];
        const last = new Map<string, string>();
        for (const s of states) {
          for (const sig of s.signals) {
            const prev = last.get(sig.id);
            if (prev && prev !== sig.state) expect(LEGAL[prev as keyof typeof LEGAL]).toContain(sig.state);
            last.set(sig.id, sig.state);
          }
        }
        const final = states[states.length - 1] as WorldState;
        expect(final.status).not.toBe('running');
        for (const sig of final.signals) expect(FINAL.has(sig.state)).toBe(true);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P10 feasible assignment', () => {
  it('assignments match drone type and each drone has at most one active mission', () => {
    fc.assert(
      fc.property(seedArb, scheduleArb(300), (seed, cmds) => {
        const r = run(seed, cmds);
        for (const s of r.states as WorldState[]) {
          const perDrone = new Map<string, number>();
          for (const m of s.missions) {
            if (m.status !== 'ACTIVE' && m.status !== 'PROPOSED') continue;
            const d = s.drones.find((x) => x.id === m.droneId);
            expect(d).toBeDefined();
            if (m.type !== 'RETURN') expect(d?.kind).toBe(MISSION_KIND[m.type]);
            if (m.status === 'ACTIVE') perDrone.set(m.droneId as string, (perDrone.get(m.droneId as string) ?? 0) + 1);
          }
          for (const n of perDrone.values()) expect(n).toBeLessThanOrEqual(1);
          for (const d of s.drones) {
            if (!d.missionId) continue;
            const m = s.missions.find((x) => x.id === d.missionId);
            expect(m?.status).toBe('ACTIVE');
            expect(m?.droneId).toBe(d.id);
          }
        }
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});
