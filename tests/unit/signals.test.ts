import { describe, expect, it } from 'vitest';
import { makeCtx } from '../../src/sim/ctx';
import { inject } from '../../src/sim/drones/faults';
import { createWorld } from '../../src/sim/init';
import { stepSignalLifecycle, thermalScan } from '../../src/sim/signals/ghost';
import { bearing, stepRadar, sweptThisTick, SWEEP_TICKS } from '../../src/sim/signals/radar';
import { step } from '../../src/sim/step';
import { decayRate, stepVictims } from '../../src/sim/victims';
import { stepWatchdog } from '../../src/sim/crew/watchdog';
import { testLevel } from '../helpers';

describe('SOS signals (R3)', () => {
  it('R3.1 each signal has position, error radius, strength, credibility, estimate, first time', () => {
    const { state } = createWorld(3, testLevel());
    for (const s of state.signals) {
      expect(s.errorRadius).toBeGreaterThan(0);
      expect(s.strength).toBeGreaterThan(0);
      expect(s.credibility).toBeGreaterThan(0);
      expect(s.peopleEstimate).toBeGreaterThan(0);
      expect(s.appearAt).toBeGreaterThanOrEqual(0);
    }
  });
  it('R3.2 ghost ratio follows the level config', () => {
    const none = createWorld(3, testLevel({ ghostRatio: 0, sites: 12 })).state.signals.filter((s) => s.isGhost).length;
    expect(none).toBe(0);
    const { state } = createWorld(3, testLevel({ ghostRatio: 0.25, sites: 12 }));
    const ratio = state.signals.filter((s) => s.isGhost).length / state.signals.length;
    expect(ratio).toBeCloseTo(0.25, 1);
  });
  it('R3.3 signals are hidden until the radar sweep covers them', () => {
    const { state } = createWorld(5, testLevel());
    const sig = state.signals[0];
    if (!sig) throw new Error('no signal');
    state.tick = sig.appearAt;
    const b = bearing(state.city.base, sig.pos);
    for (let i = 0; i < SWEEP_TICKS; i++) {
      state.tick++;
      const c = makeCtx(state);
      stepRadar(c);
      if (sweptThisTick(state.tick, b)) {
        expect(sig.state).toBe('DETECTED');
        return;
      }
      expect(sig.state).toBe('HIDDEN');
    }
    throw new Error('radar never swept the signal');
  });
  it('R3.4 / R10.3 thermal scan reveals within 40 m, halved in smoke', () => {
    const { state } = createWorld(9, testLevel({ ghostRatio: 0.5, sites: 6 }));
    const c = makeCtx(state);
    const [a, b] = state.signals;
    if (!a || !b) throw new Error('setup');
    a.state = 'DETECTED';
    b.state = 'DETECTED';
    thermalScan(c, { x: a.pos.x + 60, y: 0, z: a.pos.z });
    expect(a.state).toBe('DETECTED');
    thermalScan(c, { x: a.pos.x + 30, y: 0, z: a.pos.z });
    expect(['CONFIRMED', 'GHOST']).toContain(a.state);
    expect(a.state).toBe(a.isGhost ? 'GHOST' : 'CONFIRMED');
    const sec = Math.floor(b.pos.z / 10) * state.city.size + Math.floor(b.pos.x / 10);
    state.smoke[sec] = 0.9;
    thermalScan(c, { x: b.pos.x + 30, y: 0, z: b.pos.z });
    expect(b.state).toBe('DETECTED');
    thermalScan(c, { x: b.pos.x + 15, y: 0, z: b.pos.z });
    expect(b.state).not.toBe('DETECTED');
  });
  it('ghost credibility distribution overlaps real ones', () => {
    const creds = { g: [] as number[], r: [] as number[] };
    for (let seed = 0; seed < 20; seed++) {
      for (const s of createWorld(seed, testLevel({ ghostRatio: 0.3, sites: 8 })).state.signals) (s.isGhost ? creds.g : creds.r).push(s.credibility);
    }
    expect(Math.max(...creds.g)).toBeGreaterThan(Math.min(...creds.r));
    expect(Math.min(...creds.g)).toBeLessThan(Math.max(...creds.r));
  });
});

describe('Victims (R2.4)', () => {
  it('vitality drops 3× faster in hazard sectors', () => {
    const { state } = createWorld(4, testLevel({ initialFires: 0 }));
    const [v1, v2] = state.victims;
    if (!v1 || !v2) throw new Error('setup');
    for (const s of state.signals) s.appearAt = 0;
    v1.vitality = 100;
    v2.vitality = 100;
    v2.sector = v1.sector === 0 ? 1 : 0;
    state.fire[v1.sector] = 1;
    state.fire[v2.sector] = 0;
    const c = makeCtx(state);
    const rate = decayRate(c);
    stepVictims(c);
    expect(100 - v1.vitality).toBeCloseTo(rate * 3, 6);
    expect(100 - v2.vitality).toBeCloseTo(rate, 6);
  });
  it('signals resolve when all their victims are extracted', () => {
    const { state } = createWorld(4, testLevel());
    const sig = state.signals.find((s) => !s.isGhost);
    if (!sig) throw new Error('setup');
    sig.state = 'CONFIRMED';
    for (const v of state.victims) if (v.signalId === sig.id) v.state = 'EXTRACTED';
    stepSignalLifecycle(makeCtx(state));
    expect(sig.state).toBe('RESOLVED');
  });
});

describe('Faults + Watchdog (R11)', () => {
  it('R11.3 watchdog suggests a fix in the same tick the fault appears', () => {
    const { state } = createWorld(4, testLevel({ faultRatePerMin: 0 }));
    const d = state.drones[0];
    if (!d) throw new Error('setup');
    d.state = 'EN_ROUTE';
    const c = makeCtx(state);
    inject(c, d, 'DISCONNECT');
    stepWatchdog(c);
    const sug = c.events.find((e) => e.type === 'SUGGESTION');
    expect(sug?.source).toBe('WATCHDOG');
    expect(state.alerts[0]?.suggestion).toEqual({ t: 'RECONNECT', droneId: d.id });
  });
  it('a disconnected drone is lost if never reconnected; RECONNECT recovers it', () => {
    let { state } = createWorld(4, testLevel({ faultRatePerMin: 0, defaultMode: 'MANUAL', durationTicks: 3000, sites: 12, signalPacing: { firstAt: 5, interval: [200, 300] } }));
    const d = state.drones[0];
    if (!d) throw new Error('setup');
    d.state = 'EN_ROUTE';
    d.pos = { ...d.pos, y: 40 };
    inject(makeCtx(state), d, 'DISCONNECT');
    const recovered = step(state, [{ t: 'RECONNECT', droneId: d.id }]);
    let s = recovered.state;
    for (let i = 0; i < 25; i++) s = step(s).state;
    expect(s.drones[0]?.fault).toBeUndefined();
    for (let i = 0; i < 620; i++) state = step(state).state;
    expect(state.drones[0]?.state).toBe('LOST');
  });
});
