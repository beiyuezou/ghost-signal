import { describe, expect, it } from 'vitest';
import { getLevel } from '../../src/config/levels';
import { runHeadless } from '../../src/sim/headless';
import { scoreFromEvents, rescueRate } from '../../src/sim/scoring';

describe('headless full level (auto mode)', () => {
  for (const id of ['level1', 'level2', 'level3']) {
    it(`${id} runs to completion without exceptions`, () => {
      const cfg = getLevel(id);
      const t0 = performance.now();
      const { state, log } = runHeadless(cfg, cfg.defaultSeed);
      const ms = performance.now() - t0;
      expect(state.status).not.toBe('running');
      expect(log.all().some((e) => e.type === 'LEVEL_END')).toBe(true);
      expect(scoreFromEvents(log.all())).toBe(state.score.total);
       
      console.log(id, { ticks: state.tick, ms: Math.round(ms), rescued: state.score.rescued, total: state.score.totalVictims, rate: rescueRate(state.score).toFixed(2), lost: state.score.lost, crashed: state.score.crashed, waste: state.score.ghostWaste, score: state.score.total, events: log.length });
    });
  }

  it('tutorial can be completed in manual mode by accepting plans', () => {
    const cfg = getLevel('tutorial');
    const cmds = new Map<number, { t: 'ACCEPT_PLAN' }[]>();
    for (let t = 1; t < cfg.durationTicks; t += 10) cmds.set(t, [{ t: 'ACCEPT_PLAN' }]);
    const { state } = runHeadless(cfg, cfg.defaultSeed, { commands: cmds });
    expect(state.score.rescued).toBeGreaterThan(0);
  });
});
