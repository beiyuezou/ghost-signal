import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { commandsFromLog } from '../../src/sim/blackbox/replay';
import { hashState } from '../../src/sim/hash';
import { runHeadless } from '../../src/sim/headless';
import { scoreFromEvents } from '../../src/sim/scoring';
import { PROPERTY_RUNS, scheduleArb, seedArb, testLevel } from '../helpers';

const TICKS = 160;

describe('P1 determinism', () => {
  it('same seed + same commands ⇒ identical final state hash', () => {
    const cfg = testLevel();
    fc.assert(
      fc.property(seedArb, scheduleArb(TICKS), (seed, cmds) => {
        const a = runHeadless(cfg, seed, { maxTicks: TICKS, commands: cmds });
        const b = runHeadless(cfg, seed, { maxTicks: TICKS, commands: cmds });
        expect(hashState(a.state)).toBe(hashState(b.state));
        expect(a.log.length).toBe(b.log.length);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P2 replay consistency', () => {
  it('every tick rebuilt from seed + black-box events matches the original run', () => {
    const cfg = testLevel();
    fc.assert(
      fc.property(seedArb, scheduleArb(TICKS), (seed, cmds) => {
        const orig = runHeadless(cfg, seed, { maxTicks: TICKS, commands: cmds, keepStates: true });
        const fromLog = commandsFromLog(orig.log.all());
        const hashes = (orig.states ?? []).map(hashState);
        const rebuilt: string[] = [];
        const replay = runHeadless(cfg, seed, { maxTicks: TICKS, commands: fromLog, keepStates: true });
        for (const s of replay.states ?? []) rebuilt.push(hashState(s));
        expect(rebuilt).toEqual(hashes);
        expect(replay.log.all()).toEqual(orig.log.all());
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});

describe('P11 score consistency', () => {
  it('final score equals the score recomputed from black-box events', () => {
    const cfg = testLevel();
    fc.assert(
      fc.property(seedArb, scheduleArb(TICKS), (seed, cmds) => {
        const r = runHeadless(cfg, seed, { commands: cmds });
        expect(r.state.status).not.toBe('running');
        expect(scoreFromEvents(r.log.all())).toBe(r.state.score.total);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });
});
