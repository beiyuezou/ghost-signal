import fc from 'fast-check';
import type { LevelConfig } from '../src/config/levelSchema';
import type { Command } from '../src/sim/types';

/** Small, eventful level used by property tests (fast to simulate). */
export function testLevel(over: Partial<LevelConfig> = {}): LevelConfig {
  return {
    id: 'test',
    order: 99,
    name: { zh: '测试', en: 'Test' },
    brief: { zh: '测试', en: 'Test' },
    gridSize: 12,
    durationTicks: 400,
    defaultSeed: 1,
    collapseRatio: [0.3, 0.4],
    drones: { SCOUT: 2, COURIER: 1, LIFTER: 2 },
    sites: 4,
    victimsPerSite: [1, 3],
    ghostRatio: 0.25,
    signalPacing: { firstAt: 5, interval: [15, 40] },
    initialFires: 2,
    fireSpread: 0.03,
    wind: { speed: [2, 8], shifts: 2 },
    aftershocks: { count: 2, firstAt: 40, interval: [60, 100] },
    faultRatePerMin: 4,
    vitalityDecay: 0.15,
    defaultMode: 'AUTO',
    unlockRequires: null,
    tutorial: false,
    endless: false,
    ...over,
  };
}

const droneId = fc.constantFrom('S-1', 'S-2', 'C-3', 'L-4', 'L-5', 'X-9');
const sigId = fc.integer({ min: 1, max: 40 }).map((n) => `S${n}`);
const misId = fc.integer({ min: 1, max: 200 }).map((n) => `M${n}`);
const tri = fc.constantFrom(-1, 0, 1) as fc.Arbitrary<-1 | 0 | 1>;
const pilotTarget = fc.oneof(
  fc.record({ kind: fc.constant('unit' as const), id: fc.constantFrom('W-1', 'B-1', 'V-1', 'V-9') }),
  fc.record({ kind: fc.constant('drone' as const), id: droneId }),
);
/** Piloting commands (R23): taking a vehicle, steering, acting, handing back. */
export const pilotArb: fc.Arbitrary<Command> = fc.oneof(
  fc.record({ t: fc.constant('PILOT_TAKE' as const), target: pilotTarget }),
  fc.constant<Command>({ t: 'PILOT_RELEASE' }),
  fc.record({ t: fc.constant('PILOT_INPUT' as const), input: fc.record({ throttle: tri, steer: tri, lift: tri, boost: fc.boolean(), brake: fc.boolean() }) }),
  fc.constant<Command>({ t: 'PILOT_ACT' }),
);

export const commandArb: fc.Arbitrary<Command> = fc.oneof(
  fc.constant<Command>({ t: 'ACCEPT_PLAN' }),
  fc.record({ t: fc.constant('REASSIGN' as const), droneId, missionId: misId }),
  fc.record({ t: fc.constant('DISPATCH' as const), droneId, signalId: sigId, type: fc.constantFrom('VERIFY', 'SEARCH', 'DELIVER', 'EXTRACT') as fc.Arbitrary<'VERIFY'> }),
  fc.record({ t: fc.constant('SET_PRIORITY' as const), signalId: sigId, score: fc.integer({ min: 0, max: 100 }) }),
  fc.record({ t: fc.constant('UNLOCK_PRIORITY' as const), signalId: sigId }),
  fc.record({ t: fc.constant('RECALL' as const), droneId }),
  fc.record({ t: fc.constant('CANCEL_MISSION' as const), missionId: misId }),
  fc.record({ t: fc.constant('MARK_GHOST' as const), signalId: sigId }),
  fc.record({ t: fc.constant('THERMAL_SCAN' as const), pos: fc.record({ x: fc.integer({ min: 0, max: 120 }), y: fc.constant(0), z: fc.integer({ min: 0, max: 120 }) }) }),
  fc.record({ t: fc.constant('RECONNECT' as const), droneId }),
  fc.record({ t: fc.constant('SET_MODE' as const), mode: fc.constantFrom('AUTO', 'MANUAL') as fc.Arbitrary<'AUTO'> }),
  pilotArb,
  pilotArb,
);

export const scheduleArb = (maxTick: number): fc.Arbitrary<Map<number, Command[]>> =>
  fc.array(fc.tuple(fc.integer({ min: 1, max: maxTick }), commandArb), { maxLength: 25 }).map((pairs) => {
    const m = new Map<number, Command[]>();
    for (const [t, c] of pairs) m.set(t, [...(m.get(t) ?? []), c]);
    return m;
  });

export const seedArb = fc.integer({ min: 0, max: 0x7fffffff });

export const PROPERTY_RUNS = 200;
