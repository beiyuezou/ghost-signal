/** CRT radar sweep (R3.3, R9). One revolution = 40 ticks = 4 s. */
import type { Ctx } from '../ctx';
import type { SosSignal, Vec3 } from '../types';

export const SWEEP_TICKS = 40;
const TAU = Math.PI * 2;

export function sweepAngle(tick: number): number {
  return ((tick % SWEEP_TICKS) / SWEEP_TICKS) * TAU;
}

export function bearing(from: Vec3, to: Vec3): number {
  const a = Math.atan2(to.z - from.z, to.x - from.x);
  return a < 0 ? a + TAU : a;
}

/** Bucket the sweep covers on this tick. */
export function sweptThisTick(tick: number, b: number): boolean {
  const bucket = Math.min(SWEEP_TICKS - 1, Math.floor((b / TAU) * SWEEP_TICKS));
  return bucket === tick % SWEEP_TICKS;
}

export function stepRadar(c: Ctx): void {
  const s = c.s;
  for (const sig of s.signals) {
    if (!sweptThisTick(s.tick, bearing(s.city.base, sig.pos))) continue;
    if (sig.state === 'HIDDEN') {
      if (s.tick < sig.appearAt) continue;
      detect(c, sig);
    }
    if (sig.state !== 'HIDDEN') sig.lastSwept = s.tick;
  }
}

function detect(c: Ctx, sig: SosSignal): void {
  sig.state = 'DETECTED';
  sig.firstSeen = c.s.tick;
  c.emit(
    'WORLD',
    'SIGNAL_DETECTED',
    { signalId: sig.id, pos: sig.pos, errorRadius: sig.errorRadius, people: sig.peopleEstimate, strength: round2(sig.strength) },
    [{ k: 'people', v: sig.peopleEstimate }, { k: 'unlocated', v: sig.errorRadius }],
  );
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
