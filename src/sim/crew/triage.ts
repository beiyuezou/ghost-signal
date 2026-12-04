/** CREW · Triage: priority score + human-readable reasons (R4, design 5.6, P7). */
import type { Ctx } from '../ctx';
import { FIRE_ACTIVE } from '../hazards/fire';
import { ACTIVE_SIGNAL } from '../signals/ghost';
import type { Drone, ReasonCode, SosSignal, Vec3, WorldState } from '../types';
import { sectorCenter } from '../world/sectors';
import { estimateCost } from './pathfinding';

export interface TriageInput {
  credibility: number;
  people: number;
  minVitality: number;
  distToFire: number; // metres (Infinity if none)
  pathCost: number; // metres
}

export function priorityScore(i: TriageInput): number {
  const peopleFactor = Math.min(i.people / 5, 1);
  const urgency = 1 - Math.max(0, Math.min(100, i.minVitality)) / 100;
  const hazardProximity = Math.max(0, Math.min(1, 1 - i.distToFire / 100));
  const accessibility = 1 / (1 + Math.max(0, i.pathCost) / 500);
  const c = Math.max(0, Math.min(1, i.credibility));
  return Math.round(100 * c * (0.4 * peopleFactor + 0.35 * urgency + 0.25 * hazardProximity) * accessibility);
}

export function priorityReasons(i: TriageInput, sig: SosSignal): ReasonCode[] {
  const r: ReasonCode[] = [{ k: 'people', v: i.people }];
  if (i.minVitality < 50) r.push({ k: 'vitalityLow', v: Math.round(i.minVitality) });
  else r.push({ k: 'vitality', v: Math.round(i.minVitality) });
  if (i.distToFire < 100) r.push({ k: 'fireNear', v: Math.max(10, Math.ceil(i.distToFire / 10) * 10) });
  r.push({ k: 'credibility', v: Math.round(i.credibility * 100) });
  if (i.pathCost > 250) r.push({ k: 'far', v: Math.round(i.pathCost) });
  if (sig.suspectedGhost) r.push({ k: 'ghostSuspect' });
  if (sig.errorRadius > 15) r.push({ k: 'unlocated', v: sig.errorRadius });
  return r;
}

export function availableDrones(s: WorldState): Drone[] {
  return s.drones.filter(
    (d) =>
      d.state === 'IDLE' ||
      d.state === 'CHARGING' ||
      (d.state === 'RETURNING' && !d.missionId),
  );
}

export function fireDistance(s: WorldState, p: Vec3): number {
  let best = Infinity;
  for (let i = 0; i < s.fire.length; i++) {
    if ((s.fire[i] as number) <= FIRE_ACTIVE) continue;
    const c = sectorCenter(s.city.size, i);
    const d = Math.hypot(c.x - p.x, c.z - p.z);
    if (d < best) best = d;
  }
  return best;
}

export function triageInput(s: WorldState, sig: SosSignal, avail: readonly Drone[]): TriageInput {
  let pathCost = Infinity;
  for (const d of avail) pathCost = Math.min(pathCost, estimateCost(d.pos, sig.pos));
  if (!Number.isFinite(pathCost)) pathCost = estimateCost(s.city.base, sig.pos);
  return {
    credibility: sig.suspectedGhost ? sig.credibility * 0.3 : sig.credibility,
    people: sig.peopleEstimate,
    minVitality: sig.vitalityEstimate,
    distToFire: fireDistance(s, sig.pos),
    pathCost,
  };
}

export function stepTriage(c: Ctx): void {
  const s = c.s;
  const avail = availableDrones(s);
  for (const sig of s.signals) {
    if (!ACTIVE_SIGNAL.has(sig.state)) continue;
    const inp = triageInput(s, sig, avail);
    const computed = priorityScore(inp);
    const reasons = priorityReasons(inp, sig);
    const prev = sig.priority;
    if (prev?.lockedByPlayer) {
      sig.priority = { ...prev, reasons: [...reasons, { k: 'locked' }] };
      continue;
    }
    const isNew = !prev;
    sig.priority = { score: computed, reasons, lockedByPlayer: false, logged: prev?.logged ?? computed };
    if (isNew || Math.abs(computed - (prev?.logged ?? computed)) >= 10) {
      sig.priority.logged = computed;
      c.emit('TRIAGE', isNew ? 'PRIORITY_SET' : 'PRIORITY_CHANGED', { signalId: sig.id, score: computed }, reasons);
    }
  }
}
