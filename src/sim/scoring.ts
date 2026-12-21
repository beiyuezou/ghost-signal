/** Scoring (R13.2, P11). */
import type { BlackBoxEvent, ScoreState, WorldState } from './types';

export const POINTS = { rescued: 100, crashed: -150, ghostWaste: -30, vitalityFactor: 0.5 } as const;

export function totalScore(s: Pick<ScoreState, 'rescued' | 'vitalityBonus' | 'crashed' | 'ghostWaste'>): number {
  return s.rescued * POINTS.rescued + Math.round(s.vitalityBonus) + s.crashed * POINTS.crashed + s.ghostWaste * POINTS.ghostWaste;
}

export function emptyScore(): ScoreState {
  return { rescued: 0, vitalityBonus: 0, crashed: 0, ghostWaste: 0, total: 0, lost: 0, totalVictims: 0 };
}

export function updateScore(s: WorldState): void {
  const appeared = new Set(s.signals.filter((x) => !x.isGhost && x.appearAt <= s.tick).map((x) => x.id));
  let total = 0;
  for (const v of s.victims) if (appeared.has(v.signalId)) total++;
  s.score.totalVictims = total;
  s.score.total = totalScore(s.score);
}

/** Recompute the score purely from black-box events. */
export function scoreFromEvents(events: readonly BlackBoxEvent[]): number {
  let rescued = 0;
  let vitalityBonus = 0;
  let crashed = 0;
  let ghostWaste = 0;
  for (const e of events) {
    if (e.type === 'VICTIM_EXTRACTED') {
      rescued++;
      vitalityBonus += ((e.payload as { vitality: number }).vitality ?? 0) * POINTS.vitalityFactor;
    } else if (e.type === 'DRONE_LOST' || e.type === 'UNIT_DOWN') crashed++;
    else if (e.type === 'GHOST_WASTE') ghostWaste++;
  }
  return totalScore({ rescued, vitalityBonus, crashed, ghostWaste });
}

export function rescueRate(s: ScoreState): number {
  return s.totalVictims > 0 ? s.rescued / s.totalVictims : 0;
}

export function stars(s: ScoreState): number {
  const r = rescueRate(s);
  if (r >= 0.8 && s.crashed === 0) return 3;
  if (r >= 0.6) return 2;
  if (r >= 0.4) return 1;
  return 0;
}

/** Mission mode stars: finishing at all is 1, inside 75 % of the time 2, inside half the time 3. */
export function missionStars(s: WorldState): number {
  const cfg = s.config;
  if (!cfg.objective || s.status !== 'won') return 0;
  const used = s.endedAt / Math.max(1, cfg.durationTicks);
  return used <= 0.5 ? 3 : used <= 0.75 ? 2 : 1;
}
