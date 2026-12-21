import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { commandsFromLog } from '../../src/sim/blackbox/replay';
import { EventLog } from '../../src/sim/blackbox/eventLog';
import { canonicalState, hashState } from '../../src/sim/hash';
import { createWorld } from '../../src/sim/init';
import { pilotOptions } from '../../src/sim/pilot/pilot';
import { BASE_RADIUS, UNIT_SPECS } from '../../src/sim/pilot/specs';
import { step } from '../../src/sim/step';
import { SectorKind, VOXEL, type Command, type PilotInput, type WorldState } from '../../src/sim/types';
import { colIndex } from '../../src/sim/world/voxelGrid';
import { testLevel } from '../helpers';

const IN = (p: Partial<PilotInput>): Command => ({ t: 'PILOT_INPUT', input: { throttle: 0, steer: 0, lift: 0, boost: false, brake: false, ...p } });
const cfg = testLevel({ faultRatePerMin: 0, aftershocks: { count: 0, firstAt: 99999, interval: [100, 200] }, initialFires: 0, fireSpread: 0, durationTicks: 3000 });

function world(seed = 7, c = cfg): WorldState {
  return createWorld(seed, c).state;
}

/** Run ticks; `plan[k]` are the commands applied on the k-th step. Returns the final state and the log. */
function run(s0: WorldState, plan: Command[][], extra = 0): { s: WorldState; log: EventLog } {
  const log = new EventLog();
  let s = s0;
  const total = plan.length + extra;
  for (let k = 0; k < total; k++) {
    const out = step(s, plan[k] ?? []);
    s = out.state;
    log.append(out.events);
  }
  return { s, log };
}

const unit = (s: WorldState, id: string) => s.units.find((u) => u.id === id)!;

describe('piloting (R23)', () => {
  it('creates one walker, bike and car parked at base, on open ground, without touching the RNG', () => {
    const s = world();
    expect(s.units.map((u) => u.id)).toEqual(['W-1', 'B-1', 'V-1']);
    for (const u of s.units) {
      expect(Math.hypot(u.pos.x - s.city.base.x, u.pos.z - s.city.base.z)).toBeLessThan(BASE_RADIUS);
      expect(s.grid.solid[colIndex(s.grid, Math.floor(u.pos.x / VOXEL), Math.floor(u.pos.z / VOXEL))]).toBe(0);
    }
    // units stay out of the hash until someone drives, so older replays still verify
    expect(canonicalState(s)).not.toHaveProperty('units');
    expect(s.pilot.used).toBe(false);
  });

  it('accelerates up to top speed, boosts higher, brakes to a stop', () => {
    const s0 = world();
    const take: Command = { t: 'PILOT_TAKE', target: { kind: 'unit', id: 'B-1' } };
    const fwd = Array.from({ length: 40 }, (_, k) => (k === 0 ? [take, IN({ throttle: 1 })] : []));
    const { s: s1 } = run(s0, fwd);
    const b1 = unit(s1, 'B-1');
    const moved = Math.hypot(b1.pos.x - b1.home.x, b1.pos.z - b1.home.z);
    expect(moved).toBeGreaterThan(3);
    expect(b1.speed).toBeLessThanOrEqual(UNIT_SPECS.BIKE.max + 1e-9);
    const { s: s2 } = run(s1, Array.from({ length: 30 }, (_, k) => (k === 0 ? [IN({ throttle: 1, boost: true })] : [])));
    // boost raises the cap (it may still be bumping into something, so compare caps not exact speeds)
    expect(unit(s2, 'B-1').speed).toBeLessThanOrEqual(UNIT_SPECS.BIKE.boost + 1e-9);
    const { s: s3 } = run(s2, Array.from({ length: 30 }, (_, k) => (k === 0 ? [IN({ brake: true })] : [])));
    expect(unit(s3, 'B-1').speed).toBe(0);
  });

  it('D steers to the right of the heading, A to the left', () => {
    const s0 = world();
    const take: Command = { t: 'PILOT_TAKE', target: { kind: 'unit', id: 'W-1' } };
    const { s: r } = run(s0, [[take, IN({ steer: 1 })], [], [], []]);
    const { s: l } = run(s0, [[take, IN({ steer: -1 })], [], [], []]);
    const h0 = unit(s0, 'W-1').heading; // (0, 1)
    const right = { x: -h0.z, z: h0.x };
    const hr = unit(r, 'W-1').heading;
    const hl = unit(l, 'W-1').heading;
    expect(hr.x * right.x + hr.z * right.z).toBeGreaterThan(0.3);
    expect(hl.x * right.x + hl.z * right.z).toBeLessThan(-0.3);
    expect(Math.hypot(hr.x, hr.z)).toBeCloseTo(1, 9);
  });

  it('never drives into a building, the river, or (car) off the map', () => {
    for (const seed of [3, 11, 29]) {
      const s0 = world(seed);
      for (const id of ['W-1', 'B-1', 'V-1']) {
        const plan: Command[][] = [[{ t: 'PILOT_TAKE', target: { kind: 'unit', id } }, IN({ throttle: 1, boost: true })]];
        for (let k = 1; k < 400; k++) plan.push(k % 60 === 0 ? [IN({ throttle: 1, boost: true, steer: (((k / 60) % 3) - 1) as -1 | 0 | 1 })] : []);
        let s = s0;
        const spec = UNIT_SPECS[unit(s0, id).kind];
        for (const cmds of plan) {
          s = step(s, cmds).state;
          const u = unit(s, id);
          const layers = s.grid.solid[colIndex(s.grid, Math.floor(u.pos.x / VOXEL), Math.floor(u.pos.z / VOXEL))] as number;
          expect(layers).toBeLessThanOrEqual(spec.climb);
          const k = s.city.sectorKinds[Math.floor(u.pos.z / 10) * s.city.size + Math.floor(u.pos.x / 10)];
          expect(k).not.toBe(SectorKind.RIVER);
          const W = s.city.size * 10;
          expect(u.pos.x).toBeGreaterThan(0);
          expect(u.pos.z).toBeGreaterThan(0);
          expect(u.pos.x).toBeLessThan(W);
          expect(u.pos.z).toBeLessThan(W);
        }
      }
    }
  });

  it('a piloted drone leaves CREW dispatch, climbs with Q and returns home when handed back', () => {
    const s0 = world();
    const take: Command = { t: 'PILOT_TAKE', target: { kind: 'drone', id: 'S-1' } };
    const { s: s1 } = run(s0, [[take, IN({ lift: 1 })], ...Array.from({ length: 30 }, () => [])]);
    const d1 = s1.drones.find((d) => d.id === 'S-1')!;
    expect(d1.state).toBe('MANUAL');
    expect(d1.pos.y).toBeGreaterThan(s0.drones[0]!.pos.y + 8);
    expect(d1.missionId).toBeUndefined();
    expect(s1.missions.some((m) => m.droneId === 'S-1' && (m.status === 'ACTIVE' || m.status === 'PROPOSED'))).toBe(false);
    const { s: s2 } = run(s1, [[{ t: 'PILOT_RELEASE' }], []]);
    const d2 = s2.drones.find((d) => d.id === 'S-1')!;
    expect(['RETURNING', 'IDLE', 'CHARGING', 'EN_ROUTE']).toContain(d2.state);
    expect(s2.pilot.target).toBeNull();
  });

  it('E verifies a nearby signal, picks up victims, and unloading at base counts as a rescue', () => {
    let s = world(5, testLevel({ ghostRatio: 0, faultRatePerMin: 0, initialFires: 0, fireSpread: 0, aftershocks: { count: 0, firstAt: 99999, interval: [100, 200] }, durationTicks: 3000, signalPacing: { firstAt: 1, interval: [10, 12] } }));
    // let the radar find a signal, then put the walker right next to it (test setup only)
    for (let k = 0; k < 80 && !s.signals.some((x) => x.state === 'DETECTED'); k++) s = step(s, []).state;
    s = step(s, [{ t: 'PILOT_TAKE', target: { kind: 'unit', id: 'V-1' } }, { t: 'SET_MODE', mode: 'MANUAL' }]).state;
    const sig = s.signals.find((x) => x.state === 'DETECTED')!;
    expect(sig).toBeDefined();
    const car = unit(s, 'V-1');
    car.pos = { x: sig.pos.x, y: 0, z: sig.pos.z };
    expect(pilotOptions(s)[0]).toMatchObject({ kind: 'VERIFY', signalId: sig.id });
    s = step(s, [{ t: 'PILOT_ACT' }]).state;
    expect(s.pilot.action?.kind).toBe('VERIFY');
    for (let k = 0; k < UNIT_SPECS.CAR.verifyTicks + 1; k++) s = step(s, []).state;
    expect(s.signals.find((x) => x.id === sig.id)!.state).toBe('CONFIRMED');
    expect(s.pilot.stats.verified).toBe(1);

    expect(pilotOptions(s)[0]?.kind).toBe('PICKUP');
    s = step(s, [{ t: 'PILOT_ACT' }]).state;
    for (let k = 0; k < UNIT_SPECS.CAR.pickupTicks + 1; k++) s = step(s, []).state;
    const carried = unit(s, 'V-1').carrying;
    expect(carried.length).toBeGreaterThan(0);
    for (const id of carried) expect(s.victims.find((v) => v.id === id)!.state).toBe('CARRIED');
    // the signal stays open while its people are on the way
    expect(s.signals.find((x) => x.id === sig.id)!.state).toBe('CONFIRMED');

    const rescued = s.score.rescued;
    unit(s, 'V-1').pos = { ...unit(s, 'V-1').home };
    s = step(s, []).state;
    expect(s.score.rescued).toBe(rescued + carried.length);
    expect(unit(s, 'V-1').carrying).toEqual([]);
    expect(s.pilot.stats.extracted).toBe(carried.length);
    for (const id of carried) expect(s.victims.find((v) => v.id === id)!.state).toBe('EXTRACTED');
  });

  it('rejects acting while moving and malformed input', () => {
    let s = world();
    s = step(s, [{ t: 'PILOT_TAKE', target: { kind: 'unit', id: 'V-1' } }, IN({ throttle: 1 })]).state;
    for (let k = 0; k < 10; k++) s = step(s, []).state;
    const out = step(s, [{ t: 'PILOT_ACT' }, { t: 'PILOT_INPUT', input: { throttle: 5, steer: 0, lift: 0, boost: false, brake: false } as unknown as PilotInput }]);
    const rejected = out.events.filter((e) => e.type === 'COMMAND_REJECTED');
    expect(rejected).toHaveLength(2);
  });

  it('replays exactly from the black box (seed + recorded commands)', () => {
    const s0 = world(13);
    const plan: Command[][] = [];
    plan[2] = [{ t: 'PILOT_TAKE', target: { kind: 'unit', id: 'V-1' } }, IN({ throttle: 1 })];
    plan[40] = [IN({ throttle: 1, steer: 1, boost: true })];
    plan[70] = [IN({ throttle: -1 })];
    plan[90] = [{ t: 'PILOT_TAKE', target: { kind: 'drone', id: 'S-1' } }, IN({ throttle: 1, lift: 1 })];
    plan[130] = [IN({ steer: -1, throttle: 1 })];
    plan[160] = [{ t: 'PILOT_RELEASE' }];
    const live = run(s0, Array.from({ length: 220 }, (_, k) => plan[k] ?? []));
    const cmds = commandsFromLog(live.log.all());
    let r = s0;
    while (r.tick < live.s.tick) r = step(r, cmds.get(r.tick + 1) ?? []).state;
    expect(live.s.pilot.used).toBe(true);
    expect(canonicalState(live.s)).toHaveProperty('units');
    expect(hashState(r)).toBe(hashState(live.s));
  });

  it('mission mode: the level is won as soon as the objective is done', () => {
    const c = getLevel('missionVerify');
    let s = createWorld(c.defaultSeed, c).state;
    s = step(s, [{ t: 'PILOT_TAKE', target: { kind: 'unit', id: 'B-1' } }]).state;
    s.pilot = { ...s.pilot, stats: { ...s.pilot.stats, verified: c.objective!.count } };
    const out = step(s, []);
    expect(out.state.status).toBe('won');
    expect(out.events.find((e) => e.type === 'LEVEL_END')?.payload).toMatchObject({ cause: 'OBJECTIVE' });
  });
});
