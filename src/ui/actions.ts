import type { LevelConfig } from '../config/levelSchema';
import type { ReplayFile } from '../sim/blackbox/serialize';
import type { Command, Drone, MissionType, SosSignal } from '../sim/types';
import { getCtrl } from '../game/session';
import { useStore } from '../state/store';

let nonce = 1;

export function launch(levelId: string, seed: number, replay: ReplayFile | null = null): void {
  useStore.getState().set({ launch: { levelId, seed, replay, nonce: nonce++ }, screen: 'game', result: null, modal: null });
}

/** Queue a player command; null when accepted, otherwise the rejection reason. */
export function cmd(c: Command): string | null {
  const ctrl = getCtrl();
  return ctrl ? ctrl.command(c) : 'no game';
}

/** Mission type a drone would perform on a signal when dragged onto it. */
export function missionFor(d: Drone, sig: SosSignal): MissionType {
  if (d.kind === 'SCOUT') return sig.state === 'DETECTED' ? 'VERIFY' : 'SEARCH';
  if (d.kind === 'COURIER') return 'DELIVER';
  return 'EXTRACT';
}

/** Game clock: midnight → 06:00 across the level duration. */
export function gameClock(tick: number, cfg: LevelConfig): string {
  const minutes = cfg.durationTicks > 0 ? (tick / cfg.durationTicks) * 360 : (tick * 3) / 60;
  const m = Math.floor(minutes) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function realTime(ticks: number): string {
  const s = Math.max(0, Math.round(ticks / 10));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}
