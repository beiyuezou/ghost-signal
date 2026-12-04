/** Victim vitality (R2.4). Decay starts when their signal first appears. */
import type { Ctx } from './ctx';
import type { SosSignal } from './types';
import { inHazard } from './world/sectors';

export const HAZARD_MULT = 3;
export const SUPPLIED_MULT = 0.5;

export function decayRate(c: Ctx): number {
  const s = c.s;
  const base = s.config.vitalityDecay;
  return s.config.endless ? base * (1 + s.tick / 12000) : base;
}

export function stepVictims(c: Ctx): void {
  const s = c.s;
  const rate = decayRate(c);
  const sigById = new Map<string, SosSignal>(s.signals.map((x) => [x.id, x]));
  for (const v of s.victims) {
    if (v.state !== 'TRAPPED' && v.state !== 'SUPPLIED') continue;
    const sig = sigById.get(v.signalId);
    if (!sig || s.tick < sig.appearAt) continue;
    let r = rate;
    if (v.state === 'SUPPLIED') r *= SUPPLIED_MULT;
    if (inHazard(s, v.sector)) r *= HAZARD_MULT;
    v.vitality = Math.max(0, v.vitality - r);
    if (v.vitality <= 0) {
      v.state = 'LOST';
      s.score.lost++;
      c.emit('WORLD', 'VICTIM_LOST', { victimId: v.id, signalId: v.signalId });
    }
  }
}
