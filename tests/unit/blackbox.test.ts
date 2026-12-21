import { describe, expect, it } from 'vitest';
import { LEVELS, getLevel } from '../../src/config/levels';
import { validateLevel } from '../../src/config/levelSchema';
import { EventLog } from '../../src/sim/blackbox/eventLog';
import { advanceReplay, startReplay, stateAt } from '../../src/sim/blackbox/replay';
import { REPLAY_FORMAT, deserializeReplay, serializeReplay } from '../../src/sim/blackbox/serialize';
import { hashState } from '../../src/sim/hash';
import { runHeadless } from '../../src/sim/headless';
import { stars, totalScore } from '../../src/sim/scoring';
import { testLevel } from '../helpers';

describe('level configs', () => {
  it('all shipped configs validate and include 3 levels + endless + tutorial + 3 missions', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(['tutorial', 'level1', 'level2', 'level3', 'endless', 'missionVerify', 'missionSupply', 'missionExtract']);
    expect(getLevel('level1').ghostRatio).toBe(0);
    expect(getLevel('level2').ghostRatio).toBe(0.15);
    expect(getLevel('level3').ghostRatio).toBe(0.25);
  });
  it('invalid configs are rejected with field errors', () => {
    const r = validateLevel({ ...getLevel('level1'), gridSize: 3, ghostRatio: 2 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/gridSize.*ghostRatio|ghostRatio.*gridSize/);
  });
});

describe('scoring (R13.2)', () => {
  it('rescued×100 + vitality bonus − crashes×150 − ghost waste×30', () => {
    expect(totalScore({ rescued: 5, vitalityBonus: 120.4, crashed: 1, ghostWaste: 2 })).toBe(500 + 120 - 150 - 60);
    expect(stars({ rescued: 9, totalVictims: 10, crashed: 0, vitalityBonus: 0, ghostWaste: 0, total: 0, lost: 1 })).toBe(3);
    expect(stars({ rescued: 6, totalVictims: 10, crashed: 0, vitalityBonus: 0, ghostWaste: 0, total: 0, lost: 4 })).toBe(2);
  });
});

describe('black box (R12)', () => {
  it('R12.1 every event has tick, source, type and payload', () => {
    const r = runHeadless(testLevel(), 12);
    for (const e of r.log.all()) {
      expect(typeof e.tick).toBe('number');
      expect(['PLAYER', 'TRIAGE', 'DISPATCHER', 'NAVIGATOR', 'WATCHDOG', 'WORLD']).toContain(e.source);
      expect(e.type.length).toBeGreaterThan(0);
    }
  });
  it('R12.2 can filter by source and type', () => {
    const r = runHeadless(testLevel(), 12);
    const only = r.log.filter(new Set(['WORLD']), new Set(['SIGNAL_DETECTED']));
    expect(only.every((e) => e.source === 'WORLD' && e.type === 'SIGNAL_DETECTED')).toBe(true);
    expect(only.length).toBeGreaterThan(0);
  });
  it('rejects out-of-order appends', () => {
    const log = new EventLog();
    log.append([{ seq: 5, tick: 1, source: 'WORLD', type: 'X', payload: null }]);
    expect(() => log.append([{ seq: 4, tick: 2, source: 'WORLD', type: 'X', payload: null }])).toThrow();
  });
  it('R12.3/R12.4/R12.5 export → import → replay reproduces every checkpoint and the final hash', () => {
    const cfg = testLevel();
    const cmds = new Map([[30, [{ t: 'SET_MODE' as const, mode: 'MANUAL' as const }]], [60, [{ t: 'ACCEPT_PLAN' as const }]], [90, [{ t: 'SET_MODE' as const, mode: 'AUTO' as const }]]]);
    const orig = runHeadless(cfg, 77, { commands: cmds, keepStates: true, variant: 2 });
    const file = serializeReplay({
      format: REPLAY_FORMAT,
      version: 1,
      levelId: cfg.id,
      seed: 77,
      variant: 2,
      createdAt: 'now',
      finalTick: orig.state.tick,
      finalHash: hashState(orig.state),
      finalScore: orig.state.score.total,
      events: [...orig.log.all()],
    });
    const imported = deserializeReplay(file);
    expect(imported.variant).toBe(2);
    const cur = startReplay(cfg, imported.seed, imported.events, imported.variant);
    advanceReplay(cur, imported.finalTick);
    expect(hashState(cur.state)).toBe(imported.finalHash);
    const states = orig.states ?? [];
    for (const t of [0, 13, 57, 120, imported.finalTick]) {
      expect(hashState(stateAt(cur, t))).toBe(hashState(states[t] as never));
    }
    expect(() => deserializeReplay('{"format":"other"}')).toThrow();
    expect(() => deserializeReplay('not json')).toThrow();
    // files written before the fairness check have no variant field and load as variant 0
    const legacy = JSON.parse(file) as Record<string, unknown>;
    delete legacy.variant;
    expect(deserializeReplay(JSON.stringify(legacy)).variant).toBe(0);
  });
});
