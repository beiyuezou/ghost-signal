import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { EventLog } from '../../src/sim/blackbox/eventLog';
import { deserializeLog, serializeLog } from '../../src/sim/blackbox/serialize';
import { priorityScore, type TriageInput } from '../../src/sim/crew/triage';
import { createWorld, victimReachable } from '../../src/sim/init';
import type { BlackBoxEvent, EventSource } from '../../src/sim/types';
import { PROPERTY_RUNS, seedArb, testLevel } from '../helpers';

const triageArb: fc.Arbitrary<TriageInput> = fc.record({
  credibility: fc.double({ min: 0, max: 1, noNaN: true }),
  people: fc.integer({ min: 0, max: 10 }),
  minVitality: fc.double({ min: 0, max: 100, noNaN: true }),
  distToFire: fc.double({ min: 0, max: 400, noNaN: true }),
  pathCost: fc.double({ min: 0, max: 2000, noNaN: true }),
});

describe('P6 reachability', () => {
  it('every victim is reachable from base after generation', () => {
    fc.assert(
      fc.property(seedArb, fc.integer({ min: 12, max: 16 }), (seed, gridSize) => {
        const { state } = createWorld(seed, testLevel({ gridSize, sites: 5 }));
        for (const v of state.victims) expect(victimReachable(state, v)).toBe(true);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P7 priority monotonicity', () => {
  it('more people, lower vitality or closer fire never lowers the score', () => {
    fc.assert(
      fc.property(triageArb, fc.integer({ min: 0, max: 5 }), fc.double({ min: 0, max: 100, noNaN: true }), fc.double({ min: 0, max: 400, noNaN: true }), (base, dp, dv, df) => {
        const s0 = priorityScore(base);
        expect(priorityScore({ ...base, people: base.people + dp })).toBeGreaterThanOrEqual(s0);
        expect(priorityScore({ ...base, minVitality: Math.max(0, base.minVitality - dv) })).toBeGreaterThanOrEqual(s0);
        expect(priorityScore({ ...base, distToFire: Math.max(0, base.distToFire - df) })).toBeGreaterThanOrEqual(s0);
      }),
      { numRuns: PROPERTY_RUNS * 5 },
    );
  });
});

const sourceArb = fc.constantFrom<EventSource>('PLAYER', 'TRIAGE', 'DISPATCHER', 'NAVIGATOR', 'WATCHDOG', 'WORLD');
const jsonPayload = fc.jsonValue().map((v) => JSON.parse(JSON.stringify(v)) as unknown);
const eventsArb: fc.Arbitrary<BlackBoxEvent[]> = fc
  .array(fc.record({ dt: fc.integer({ min: 0, max: 5 }), source: sourceArb, type: fc.string({ minLength: 1, maxLength: 12 }), payload: jsonPayload, reason: fc.option(fc.string(), { nil: undefined }) }), { maxLength: 60 })
  .map((rows) => {
    let tick = 0;
    return rows.map((r, i) => {
      tick += r.dt;
      const e: BlackBoxEvent = { seq: i, tick, source: r.source, type: r.type, payload: r.payload };
      if (r.reason !== undefined) e.reason = r.reason;
      return e;
    });
  });

describe('P9 append-only log', () => {
  it('seq strictly increases; existing events cannot be modified or rejected order accepted', () => {
    fc.assert(
      fc.property(eventsArb, fc.integer({ min: 0, max: 59 }), (events, k) => {
        const log = new EventLog();
        log.append(events);
        const arr = log.all();
        for (let i = 1; i < arr.length; i++) expect((arr[i] as BlackBoxEvent).seq).toBeGreaterThan((arr[i - 1] as BlackBoxEvent).seq);
        if (arr.length > 0) {
          const e = arr[Math.min(k, arr.length - 1)] as BlackBoxEvent;
          expect(() => {
            (e as { type: string }).type = 'TAMPERED';
          }).toThrow();
          expect(() => log.append([{ ...e, seq: e.seq }])).toThrow();
          expect(() => (arr as BlackBoxEvent[]).pop()).toThrow();
        }
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P12 serialization round trip', () => {
  it('deserialize(serialize(log)) == log', () => {
    fc.assert(
      fc.property(eventsArb, (events) => {
        expect(deserializeLog(serializeLog(events))).toEqual(events);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P1 smoke: world creation deterministic', () => {
  it('same seed ⇒ same city geometry and ids', () => {
    fc.assert(
      fc.property(seedArb, (seed) => {
        const a = createWorld(seed, testLevel()).state;
        const b = createWorld(seed, testLevel()).state;
        expect(a.city).toEqual(b.city);
        expect(Array.from(a.grid.solid)).toEqual(Array.from(b.grid.solid));
        expect(a.signals.map((s) => s.id)).toEqual(b.signals.map((s) => s.id));
      }),
      { numRuns: 50 },
    );
  });
});
