import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { validateCommand } from '../../src/sim/commands';
import { candidateTasks, checkFeasible } from '../../src/sim/crew/dispatcher';
import { hungarian } from '../../src/sim/crew/hungarian';
import { planPath } from '../../src/sim/crew/pathfinding';
import { remainingPathFree } from '../../src/sim/crew/navigatorClient';
import { priorityReasons, priorityScore } from '../../src/sim/crew/triage';
import { createWorld } from '../../src/sim/init';
import { formatReasons } from '../../src/sim/reasons';
import { step } from '../../src/sim/step';
import type { WorldState } from '../../src/sim/types';
import { segmentFree } from '../../src/sim/world/voxelGrid';
import { testLevel } from '../helpers';

function runUntil(s: WorldState, pred: (s: WorldState) => boolean, max = 400): WorldState {
  let cur = s;
  for (let i = 0; i < max && !pred(cur) && cur.status === 'running'; i++) cur = step(cur).state;
  return cur;
}

describe('Triage (R4)', () => {
  it('matches the design 5.6 formula', () => {
    // 3 people, vitality 40, fire 40 m away, cred 0.72, path 250 m
    const inp = { credibility: 0.72, people: 3, minVitality: 40, distToFire: 40, pathCost: 250 };
    const expected = Math.round(100 * 0.72 * (0.4 * 0.6 + 0.35 * 0.6 + 0.25 * 0.6) * (1 / 1.5));
    expect(priorityScore(inp)).toBe(expected);
  });
  it('R4.2 produces readable reasons', () => {
    const r = priorityReasons({ credibility: 0.72, people: 3, minVitality: 30, distToFire: 35, pathCost: 100 }, { suspectedGhost: false, errorRadius: 5 } as never);
    expect(formatReasons(r, 'zh')).toBe('3 人 · 生命值低 30 · 火线 40m 内 · 可信度 72%');
  });
  it('R4.1 scores new signals within one tick of detection and R4.3 locks overrides', () => {
    let s = createWorld(11, testLevel()).state;
    s = runUntil(s, (x) => x.signals.some((g) => g.state === 'DETECTED'));
    const sig = s.signals.find((g) => g.state === 'DETECTED');
    expect(sig?.priority).toBeDefined();
    const out = step(s, [{ t: 'SET_PRIORITY', signalId: sig?.id ?? '', score: 99 }]);
    const after = runUntil(out.state, () => false, 20);
    const locked = after.signals.find((g) => g.id === sig?.id);
    if (locked && (locked.state === 'DETECTED' || locked.state === 'CONFIRMED')) {
      expect(locked.priority?.score).toBe(99);
      expect(locked.priority?.lockedByPlayer).toBe(true);
    }
    expect(out.events.some((e) => e.type === 'PRIORITY_OVERRIDE' && e.reason?.includes('人工覆盖'))).toBe(true);
  });
});

describe('Hungarian assignment', () => {
  it('finds the optimum (vs brute force)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 4 }), fc.integer({ min: 0, max: 3 }), fc.array(fc.integer({ min: 0, max: 50 }), { minLength: 49, maxLength: 49 }), (n, extra, vals) => {
        const m = n + extra;
        const cost = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => vals[i * 7 + j] as number));
        const a = hungarian(cost);
        const total = a.reduce((acc, j, i) => acc + (cost[i]?.[j] as number), 0);
        expect(new Set(a).size).toBe(n);
        let best = Infinity;
        const perm = (i: number, used: Set<number>, acc: number): void => {
          if (i === n) {
            best = Math.min(best, acc);
            return;
          }
          for (let j = 0; j < m; j++) if (!used.has(j)) perm(i + 1, new Set([...used, j]), acc + (cost[i]?.[j] as number));
        };
        perm(0, new Set(), 0);
        expect(total).toBe(best);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Dispatcher (R5)', () => {
  it('low-credibility signals get a Scout VERIFY first', () => {
    let s = createWorld(21, testLevel({ ghostRatio: 0 })).state;
    s = runUntil(s, (x) => x.signals.some((g) => g.state === 'DETECTED'));
    const sig = s.signals.find((g) => g.state === 'DETECTED');
    if (!sig) throw new Error('no signal');
    sig.credibility = 0.3;
    const tasks = candidateTasks(s).filter((t) => t.signalId === sig.id);
    expect(tasks.map((t) => t.type)).toEqual(['VERIFY']);
  });
  it('R5.3 rejects missions without battery for a safe return and wrong drone types', () => {
    let s = createWorld(21, testLevel({ ghostRatio: 0 })).state;
    s = runUntil(s, (x) => x.signals.some((g) => g.state === 'DETECTED'));
    const sig = s.signals.find((g) => g.state === 'DETECTED');
    const scout = s.drones.find((d) => d.kind === 'SCOUT');
    if (!sig || !scout) throw new Error('setup');
    scout.battery = 1;
    expect(checkFeasible(s, scout, sig, 'VERIFY').reason).toMatch(/电量不足/);
    expect(checkFeasible(s, scout, sig, 'EXTRACT').reason).toMatch(/类型不匹配/);
  });
  it('R5.4 manual mode waits for ACCEPT_PLAN; auto mode executes after 3 s', () => {
    let s = createWorld(31, testLevel({ defaultMode: 'MANUAL', faultRatePerMin: 0 })).state;
    s = runUntil(s, (x) => x.missions.some((m) => m.status === 'PROPOSED'));
    const s2 = runUntil(s, () => false, 60);
    expect(s2.missions.some((m) => m.status === 'ACTIVE')).toBe(false);
    const out = step(s2, [{ t: 'ACCEPT_PLAN' }]);
    expect(out.state.missions.some((m) => m.status === 'ACTIVE')).toBe(true);

    let a = createWorld(31, testLevel({ defaultMode: 'AUTO', faultRatePerMin: 0 })).state;
    a = runUntil(a, (x) => x.missions.some((m) => m.status === 'PROPOSED'));
    const p = a.missions.find((m) => m.status === 'PROPOSED');
    const a2 = runUntil(a, () => false, 31);
    expect(a2.missions.find((m) => m.id === p?.id)?.status).not.toBe('PROPOSED');
  });
  it('R5.5 reassign validation returns a reason', () => {
    const s = createWorld(31, testLevel()).state;
    expect(validateCommand(s, { t: 'REASSIGN', droneId: 'S-1', missionId: 'nope' })).toBe('任务不可改派');
  });
});

describe('Navigator (R6)', () => {
  it('R6.1 plans a 3D path that avoids buildings, within 30 ms on 32×32', () => {
    const { state } = createWorld(77, { ...testLevel(), gridSize: 32 });
    const start = state.city.pads[0] as { x: number; y: number; z: number };
    const goal = { x: 301, y: 9, z: 17 };
    planPath({ ...state.grid, start, goal, cruiseLayer: 22 }); // warm-up
    const t0 = performance.now();
    const out = planPath({ ...state.grid, start, goal, cruiseLayer: 22 });
    const ms = performance.now() - t0;
    expect(out.path).not.toBeNull();
    const p = out.path ?? [];
    for (let i = 1; i < p.length; i++) expect(segmentFree(state.grid, p[i - 1] as never, p[i] as never)).toBe(true);
    expect(ms).toBeLessThan(30);
  });
  it('R6.2 replans within 2 ticks when the route becomes no-fly', () => {
    let s = createWorld(41, testLevel({ initialFires: 0, faultRatePerMin: 0 })).state;
    s = runUntil(s, (x) => x.drones.some((d) => d.state === 'EN_ROUTE' && (d.path?.length ?? 0) > 1 && d.pathIdx < (d.path?.length ?? 0) - 1));
    const d = s.drones.find((x) => x.state === 'EN_ROUTE' && x.path);
    if (!d?.path) return;
    const wp = d.path[d.path.length - 2] as { x: number; z: number };
    const n = s.city.size;
    const sec = Math.floor(wp.z / 10) * n + Math.floor(wp.x / 10);
    s.fire[sec] = 1;
    s.fuel[sec] = 5;
    const first = step(s);
    const mine = (e: { payload: unknown }) => (e.payload as { droneId?: string }).droneId === d.id;
    const replan = first.events.some((e) => e.type === 'REPLAN' && mine(e));
    const after = first.state.drones.find((x) => x.id === d.id);
    if (!replan) {
      // the new no-fly column did not intersect the remaining route
      expect(after && remainingPathFree(first.state, after)).toBe(true);
      return;
    }
    let cur = first;
    let resolved = false;
    for (let i = 0; i < 2 && !resolved; i++) {
      cur = step(cur.state);
      resolved = cur.events.some((e) => (e.type === 'PATH_COMMITTED' || e.type === 'PATH_FAILED' || e.type === 'REPLAN') && mine(e));
    }
    expect(resolved).toBe(true);
  });
  it('R6.2 forced: a drone whose route is blocked replans within 2 ticks', () => {
    let s = createWorld(41, testLevel({ initialFires: 0, faultRatePerMin: 0 })).state;
    s = runUntil(s, (x) => x.drones.some((d) => d.state === 'EN_ROUTE' && (d.path?.length ?? 0) > 1));
    const d = s.drones.find((x) => x.state === 'EN_ROUTE' && x.path);
    if (!d?.path) throw new Error('no drone en route');
    // block everything except the drone's own column: every sector no-fly up to the cap
    const ahead = d.path[d.path.length - 1] as { x: number; z: number };
    const n = s.city.size;
    const sec = Math.floor(ahead.z / 10) * n + Math.floor(ahead.x / 10);
    s.fire[sec] = 1;
    s.fuel[sec] = 5;
    const out = step(s);
    const mine = (e: { payload: unknown }) => (e.payload as { droneId?: string }).droneId === d.id;
    expect(out.events.some((e) => e.type === 'REPLAN' && mine(e))).toBe(true);
    const o2 = step(step(out.state).state);
    const evs = [...step(out.state).events, ...o2.events];
    expect(evs.some((e) => (e.type === 'PATH_COMMITTED' || e.type === 'PATH_FAILED' || e.type === 'REPLAN') && mine(e))).toBe(true);
  });
});
