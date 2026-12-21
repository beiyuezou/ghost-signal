/** Signal reveal (CONFIRMED / GHOST), lifecycle transitions, thermal scan (R3.4, R10.3). */
import type { Ctx } from '../ctx';
import type { SignalState, SosSignal, Vec3 } from '../types';
import { sectorOf } from '../world/sectors';
import { centroid } from './sosGenerator';

export const LEGAL: Record<SignalState, readonly SignalState[]> = {
  HIDDEN: ['DETECTED', 'EXPIRED'],
  DETECTED: ['CONFIRMED', 'GHOST', 'EXPIRED', 'RESOLVED'],
  CONFIRMED: ['RESOLVED', 'EXPIRED'],
  GHOST: [],
  RESOLVED: [],
  EXPIRED: [],
};

export const FINAL: ReadonlySet<SignalState> = new Set(['GHOST', 'RESOLVED', 'EXPIRED']);
export const ACTIVE_SIGNAL: ReadonlySet<SignalState> = new Set(['DETECTED', 'CONFIRMED']);

export function transition(c: Ctx, sig: SosSignal, to: SignalState, type: string, payload: Record<string, unknown> = {}): void {
  if (!LEGAL[sig.state].includes(to)) throw new Error(`Illegal signal transition ${sig.state} → ${to}`);
  sig.state = to;
  c.emit('WORLD', type, { signalId: sig.id, ...payload });
}

export const THERMAL_RANGE = 40;
export const THERMAL_COOLDOWN_TICKS = 10;

/** Reveal truth of a DETECTED signal. Returns true if it was a ghost. */
export function reveal(c: Ctx, sig: SosSignal, by: 'SCOUT' | 'THERMAL' | 'DRONE', locate: boolean): boolean {
  if (sig.state !== 'DETECTED') return sig.isGhost;
  sig.revealedBy = by;
  if (sig.isGhost) {
    sig.credibility = 0;
    transition(c, sig, 'GHOST', 'SIGNAL_GHOST', { by });
    // any committed non-VERIFY mission towards a ghost is wasted
    for (const m of c.s.missions) {
      if (m.targetSignalId !== sig.id || m.status !== 'ACTIVE' || m.type === 'VERIFY' || m.type === 'RETURN') continue;
      m.wasted = true;
      c.s.score.ghostWaste++;
      c.emit('WORLD', 'GHOST_WASTE', { missionId: m.id, signalId: sig.id, droneId: m.droneId ?? null });
    }
    return true;
  }
  sig.credibility = 1;
  const vs = c.s.victims.filter((v) => sig.victimIds.includes(v.id));
  sig.peopleEstimate = vs.length;
  if (locate) locateSignal(sig, vs);
  transition(c, sig, 'CONFIRMED', 'SIGNAL_CONFIRMED', { by, people: vs.length, errorRadius: sig.errorRadius });
  return false;
}

export function locateSignal(sig: SosSignal, vs: readonly { pos: Vec3; state: string }[]): void {
  const alive = vs.filter((v) => v.state === 'TRAPPED' || v.state === 'SUPPLIED');
  const cen = centroid(alive.length ? alive : vs);
  if (vs.length) sig.pos = { x: cen.x, y: 0, z: cen.z };
  sig.errorRadius = Math.min(sig.errorRadius, 4);
}

export function thermalRange(c: Ctx, sig: SosSignal): number {
  const smoke = c.s.smoke[sectorOf(c.s.city.size, sig.pos)] as number;
  return smoke > 0.4 ? THERMAL_RANGE / 2 : THERMAL_RANGE;
}

/** THERMAL_SCAN at a ground point: reveals DETECTED signals in range. */
export function thermalScan(c: Ctx, pos: Vec3): string[] {
  const out: string[] = [];
  for (const sig of c.s.signals) {
    if (sig.state !== 'DETECTED') continue;
    if (Math.hypot(sig.pos.x - pos.x, sig.pos.z - pos.z) <= thermalRange(c, sig)) {
      reveal(c, sig, 'THERMAL', false);
      out.push(sig.id);
    }
  }
  return out;
}

/** Resolve / expire signals whose victims are all final; ghost fake vitality. */
export function stepSignalLifecycle(c: Ctx): void {
  const s = c.s;
  const decay = s.config.vitalityDecay;
  for (const sig of s.signals) {
    if (FINAL.has(sig.state)) continue;
    if (sig.isGhost) {
      if (s.tick >= sig.appearAt) sig.vitalityEstimate = Math.max(0, sig.vitalityEstimate - decay);
      if (sig.vitalityEstimate <= 0 && sig.state !== 'HIDDEN') transition(c, sig, 'EXPIRED', 'SIGNAL_EXPIRED', {});
      continue;
    }
    const vs = s.victims.filter((v) => v.signalId === sig.id);
    const alive = vs.filter((v) => v.state === 'TRAPPED' || v.state === 'SUPPLIED');
    if (alive.length) sig.vitalityEstimate = Math.min(...alive.map((v) => v.vitality));
    // people being carried to base keep the signal open until they arrive (or die)
    const carried = vs.some((v) => v.state === 'CARRIED');
    if (alive.length === 0 && vs.length > 0 && !carried) {
      const any = vs.some((v) => v.state === 'EXTRACTED');
      if (sig.state === 'HIDDEN') transition(c, sig, 'EXPIRED', 'SIGNAL_EXPIRED', {});
      else if (any) transition(c, sig, 'RESOLVED', 'SIGNAL_RESOLVED', {});
      else transition(c, sig, 'EXPIRED', 'SIGNAL_EXPIRED', {});
    }
  }
}
