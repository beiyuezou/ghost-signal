/** Victim vitality (R2.4). Decay starts when their signal first appears. */
import type { Ctx } from './ctx';
import type { SosSignal, WorldState } from './types';
import { inHazard } from './world/sectors';
import { CARRIED_MULT } from './pilot/specs';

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
    if (v.state !== 'TRAPPED' && v.state !== 'SUPPLIED' && v.state !== 'CARRIED') continue;
    const sig = sigById.get(v.signalId);
    if (!sig || s.tick < sig.appearAt) continue;
    let r = rate;
    if (v.state === 'SUPPLIED') r *= SUPPLIED_MULT;
    if (v.state === 'CARRIED') r *= CARRIED_MULT;
    else if (inHazard(s, v.sector)) r *= HAZARD_MULT;
    v.vitality = Math.max(0, v.vitality - r);
    if (v.vitality <= 0) {
      if (v.state === 'CARRIED') dropCarried(s, v.id);
      v.state = 'LOST';
      s.score.lost++;
      c.emit('WORLD', 'VICTIM_LOST', { victimId: v.id, signalId: v.signalId });
    }
  }
}

/** A passenger died on the way: take them off whoever was carrying them. */
function dropCarried(s: WorldState, id: string): void {
  for (const u of s.units) if (u.carrying.includes(id)) u.carrying = u.carrying.filter((x) => x !== id);
  for (const d of s.drones) if (d.carrying?.includes(id)) d.carrying = d.carrying.filter((x) => x !== id);
}
