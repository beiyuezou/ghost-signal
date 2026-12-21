/**
 * Main fixed-step simulation function (10 Hz). Pure: step(state, commands, navResults)
 * → { state, events }. Never reads clocks or Math.random.
 */
import { applyCommand } from './commands';
import { closeCtx, makeCtx, type Ctx } from './ctx';
import { stepDispatcher } from './crew/dispatcher';
import { stepNavigator, stepReplan } from './crew/navigatorClient';
import { stepTriage } from './crew/triage';
import { stepWatchdog } from './crew/watchdog';
import { stepFaults } from './drones/faults';
import { releaseDrone, stepDrones } from './drones/motion';
import { stepPilot } from './pilot/pilot';
import { stepAftershock, stepWind } from './hazards/aftershock';
import { stepCollapse } from './hazards/collapse';
import { stepFire } from './hazards/fire';
import { stepSmoke } from './hazards/smoke';
import { rescueRate, updateScore } from './scoring';
import { FINAL, stepSignalLifecycle, transition } from './signals/ghost';
import { stepRadar } from './signals/radar';
import type { Command, NavResult, StepOutput, WorldState } from './types';
import { stepVictims } from './victims';
import { updateNoFly } from './world/sectors';

export const WIN_RATE = 0.6;
export const ENDLESS_LOSS = 12;

export function cloneState(p: WorldState): WorldState {
  return {
    ...p,
    fire: p.fire.slice(),
    fuel: p.fuel.slice(),
    smoke: p.smoke,
    buildingDamage: p.buildingDamage.slice(),
    hazards: p.hazards.map((h) => ({ ...h })),
    signals: p.signals.map((x) => ({ ...x, priority: x.priority ? { ...x.priority } : undefined })),
    victims: p.victims.map((v) => ({ ...v })),
    drones: p.drones.map((d) => ({ ...d })),
    units: p.units.map((u) => ({ ...u })),
    pilot: { ...p.pilot },
    missions: p.missions.map((m) => ({ ...m })),
    alerts: p.alerts.map((a) => ({ ...a })),
    wind: { ...p.wind },
    score: { ...p.score },
    grid: { ...p.grid },
    pendingNav: p.pendingNav.slice(),
    vetoes: p.vetoes.slice(),
    pendingIgnitions: p.pendingIgnitions.slice(),
    lastShake: { ...p.lastShake },
  };
}

export function step(prev: WorldState, commands: readonly Command[] = [], navResults?: ReadonlyMap<string, NavResult>): StepOutput {
  if (prev.status !== 'running') return { state: prev, events: [] };
  const s = cloneState(prev);
  s.tick = prev.tick + 1;
  const c = makeCtx(s);

  for (const cmd of commands) applyCommand(c, cmd, 'PLAYER');

  const solidV = s.grid.solidVersion;
  const noFlyV = s.grid.noFlyVersion;
  // world
  stepWind(c);
  stepFire(c);
  stepSmoke(s);
  stepAftershock(c);
  stepCollapse(c);
  updateNoFly(s);
  // signals + victims
  stepRadar(c);
  stepVictims(c);
  stepSignalLifecycle(c);
  missionUpkeep(c);
  // drones
  stepFaults(c);
  stepDrones(c);
  stepPilot(c);
  // CREW
  stepTriage(c);
  stepDispatcher(c);
  stepNavigator(c, navResults);
  stepReplan(c, s.grid.solidVersion !== solidV || s.grid.noFlyVersion !== noFlyV);
  stepWatchdog(c);
  // score + end
  updateScore(s);
  checkEnd(c);
  closeCtx(c);
  return { state: s, events: c.events };
}

function missionUpkeep(c: Ctx): void {
  const s = c.s;
  const sigs = new Map(s.signals.map((x) => [x.id, x]));
  s.missions = s.missions.filter((m) => {
    if (m.status !== 'PROPOSED') return true;
    const sig = sigs.get(m.targetSignalId ?? '');
    return !!sig && !FINAL.has(sig.state);
  });
  for (const m of s.missions) {
    if (m.status !== 'ACTIVE') continue;
    const sig = sigs.get(m.targetSignalId ?? '');
    const d = s.drones.find((x) => x.id === m.droneId);
    if (!d || d.state === 'LOST') {
      m.status = 'FAILED';
      m.endedAt = s.tick;
      continue;
    }
    if (sig && FINAL.has(sig.state) && d.state !== 'ON_TASK') {
      m.status = 'CANCELLED';
      m.endedAt = s.tick;
      if (d.missionId === m.id) releaseDrone(c, d);
      c.emit('DISPATCHER', 'MISSION_CANCELLED', { missionId: m.id, droneId: d.id, signalId: sig.id, state: sig.state });
    }
  }
}

function checkEnd(c: Ctx): void {
  const s = c.s;
  const cfg = s.config;
  const allLost = s.drones.every((d) => d.state === 'LOST');
  const settled =
    s.tick > 60 &&
    s.signals.every((x) => FINAL.has(x.state)) &&
    !s.hazards.some((h) => h.kind === 'COLLAPSE') &&
    s.aftershocksDone >= cfg.aftershocks.count;
  const timeUp = !cfg.endless && s.tick >= cfg.durationTicks;
  const endlessOver = cfg.endless && s.score.lost >= ENDLESS_LOSS;
  const objDone = !!cfg.objective && objectiveProgress(s) >= cfg.objective.count;
  if (!(timeUp || endlessOver || settled || allLost || objDone)) return;

  for (const sig of s.signals) if (!FINAL.has(sig.state)) transition(c, sig, 'EXPIRED', 'SIGNAL_EXPIRED', { atEnd: true });
  for (const m of s.missions) {
    if (m.status === 'ACTIVE' || m.status === 'PROPOSED') {
      m.status = 'CANCELLED';
      m.endedAt = s.tick;
    }
  }
  for (const d of s.drones) d.missionId = undefined;
  const rate = rescueRate(s.score);
  s.status = cfg.objective ? (objDone ? 'won' : 'lost') : cfg.endless ? (s.score.lost >= ENDLESS_LOSS || allLost ? 'lost' : 'won') : rate >= WIN_RATE && !allLost ? 'won' : 'lost';
  s.endedAt = s.tick;
  updateScore(s);
  c.emit('WORLD', 'LEVEL_END', {
    status: s.status,
    rescued: s.score.rescued,
    total: s.score.totalVictims,
    lost: s.score.lost,
    crashed: s.score.crashed,
    ghostWaste: s.score.ghostWaste,
    score: s.score.total,
    cause: objDone ? 'OBJECTIVE' : timeUp ? 'DAWN' : endlessOver ? 'LOSSES' : allLost ? 'FLEET_LOST' : 'CLEARED',
    ...(cfg.objective ? { objective: objectiveProgress(s) } : {}),
  });
}

/** Mission mode: how much of the objective the player has done personally. */
export function objectiveProgress(s: WorldState): number {
  const o = s.config.objective;
  if (!o) return 0;
  const st = s.pilot.stats;
  return o.kind === 'VERIFY' ? st.verified : o.kind === 'SUPPLY' ? st.supplied : st.extracted;
}
