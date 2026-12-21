/** Drone movement, charging, task completion, crash handling, voxel deconfliction (R5, R6.3, P5). */
import type { Ctx } from '../ctx';
import { requestPath } from '../crew/navigatorClient';
import { reveal, locateSignal } from '../signals/ghost';
import { TICK_MS, VOXEL, type Drone, type Mission, type Vec3 } from '../types';
import { isBlocked, surfaceAlt, toVoxel, voxelKey } from '../world/voxelGrid';
import { AIRBORNE, CHARGE_RATE, HOVER_DRAIN, SPECS, isAtHome, taskTicks } from './drone';

const DT = TICK_MS / 1000;

export function stepDrones(c: Ctx): void {
  const s = c.s;
  const occ = new Map<number, string>();
  const key = (p: Vec3): number => {
    const [x, y, z] = toVoxel(p);
    return voxelKey(s.grid, x, y, z);
  };
  for (const d of s.drones) if (d.state !== 'LOST') occ.set(key(d.pos), d.id);

  for (const d of s.drones) {
    if (d.state === 'LOST') continue;
    if (AIRBORNE.has(d.state)) d.battery -= HOVER_DRAIN * (isBlockedHere(c, d) ? 3 : 1);

    if (d.state === 'IDLE' || d.state === 'CHARGING') {
      if (d.battery < 100) {
        d.state = 'CHARGING';
        d.battery = Math.min(100, d.battery + CHARGE_RATE);
        if (d.battery >= 100) d.state = 'IDLE';
      }
    } else if ((d.state === 'EN_ROUTE' || d.state === 'RETURNING') && d.path && !d.holding) {
      occ.delete(key(d.pos));
      const { pos, idx, moved } = advance(d, d.speed * DT * (d.fault?.kind === 'GPS_DRIFT' ? 0.5 : 1));
      const k = key(pos);
      const other = occ.get(k);
      if (other !== undefined && other !== d.id) {
        d.yieldTicks++;
        if (d.yieldTicks > 12) tryClimb(c, d, occ, key);
      } else {
        d.pos = pos;
        d.pathIdx = idx;
        d.distance += moved;
        d.battery -= moved * SPECS[d.kind].drainPerMetre;
        d.yieldTicks = 0;
      }
      occ.set(key(d.pos), d.id);
      if (d.path && d.pathIdx >= d.path.length) arrive(c, d);
    } else if (d.state === 'ON_TASK' && s.tick >= d.taskUntil) {
      completeTask(c, d);
    }

    if (d.battery <= 0) crash(c, d, 'BATTERY');
  }
}

function isBlockedHere(c: Ctx, d: Drone): boolean {
  const [x, y, z] = toVoxel(d.pos);
  return y >= 1 && isBlocked(c.s.grid, x, y, z);
}

function advance(d: Drone, budget: number): { pos: Vec3; idx: number; moved: number } {
  const path = d.path as Vec3[];
  let pos = d.pos;
  let idx = d.pathIdx;
  let rem = budget;
  let moved = 0;
  while (rem > 1e-9 && idx < path.length) {
    const t = path[idx] as Vec3;
    const dx = t.x - pos.x;
    const dy = t.y - pos.y;
    const dz = t.z - pos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (dist <= rem) {
      pos = { ...t };
      rem -= dist;
      moved += dist;
      idx++;
    } else {
      const f = rem / dist;
      pos = { x: pos.x + dx * f, y: pos.y + dy * f, z: pos.z + dz * f };
      moved += rem;
      rem = 0;
    }
  }
  return { pos, idx, moved };
}

function tryClimb(c: Ctx, d: Drone, occ: Map<number, string>, key: (p: Vec3) => number): void {
  const up = { ...d.pos, y: d.pos.y + VOXEL };
  const [x, y, z] = toVoxel(up);
  if (isBlocked(c.s.grid, x, y, z) || occ.has(key(up))) return;
  d.pos = up;
  d.yieldTicks = 0;
  d.path = undefined;
  if (d.navGoal) requestPath(c, d, d.navGoal);
  c.emit('NAVIGATOR', 'DECONFLICT_CLIMB', { droneId: d.id });
}

function missionOf(c: Ctx, d: Drone): Mission | undefined {
  return d.missionId ? c.s.missions.find((m) => m.id === d.missionId) : undefined;
}

function arrive(c: Ctx, d: Drone): void {
  const s = c.s;
  d.path = undefined;
  if (d.state === 'RETURNING') {
    if (isAtHome(d)) {
      d.pos = { ...d.home };
      d.state = d.battery < 100 ? 'CHARGING' : 'IDLE';
      c.emit('WORLD', 'DRONE_HOME', { droneId: d.id, battery: Math.round(d.battery) });
    } else {
      requestPath(c, d, d.home);
    }
    return;
  }
  const m = missionOf(c, d);
  if (!m) {
    goHome(c, d);
    return;
  }
  const sig = s.signals.find((x) => x.id === m.targetSignalId);
  const alive = sig ? s.victims.filter((v) => v.signalId === sig.id && (v.state === 'TRAPPED' || v.state === 'SUPPLIED')).length : 0;
  d.state = 'ON_TASK';
  d.taskUntil = s.tick + taskTicks(m.type, Math.min(d.payload, Math.max(1, alive)));
  c.emit('WORLD', 'DRONE_ON_TASK', { droneId: d.id, missionId: m.id, type: m.type });
}

function completeTask(c: Ctx, d: Drone): void {
  const s = c.s;
  const m = missionOf(c, d);
  const sig = m ? s.signals.find((x) => x.id === m.targetSignalId) : undefined;
  if (m && sig && m.status === 'ACTIVE') {
    const vs = s.victims.filter((v) => v.signalId === sig.id);
    const by = m.type === 'VERIFY' || m.type === 'SEARCH' ? 'SCOUT' : 'DRONE';
    const ghost = sig.state === 'DETECTED' ? reveal(c, sig, by, m.type === 'VERIFY' || m.type === 'SEARCH') : sig.isGhost;
    if (!ghost) {
      if (m.type === 'VERIFY' || m.type === 'SEARCH') {
        locateSignal(sig, vs);
        c.emit('WORLD', 'SIGNAL_LOCATED', { signalId: sig.id, errorRadius: sig.errorRadius });
      } else if (m.type === 'DELIVER') {
        const trapped = vs.filter((v) => v.state === 'TRAPPED').sort((a, b) => a.vitality - b.vitality || cmp(a.id, b.id));
        for (const v of trapped.slice(0, d.payload)) {
          v.state = 'SUPPLIED';
          c.emit('WORLD', 'VICTIM_SUPPLIED', { victimId: v.id, signalId: sig.id, droneId: d.id });
        }
      } else if (m.type === 'EXTRACT') {
        const alive = vs.filter((v) => v.state === 'TRAPPED' || v.state === 'SUPPLIED').sort((a, b) => a.vitality - b.vitality || cmp(a.id, b.id));
        for (const v of alive.slice(0, d.payload)) {
          v.state = 'EXTRACTED';
          v.extractedAt = s.tick;
          v.extractedVitality = Math.round(v.vitality);
          s.score.rescued++;
          s.score.vitalityBonus += v.extractedVitality * 0.5;
          c.emit('WORLD', 'VICTIM_EXTRACTED', { victimId: v.id, signalId: sig.id, droneId: d.id, vitality: v.extractedVitality, pos: v.pos });
        }
      }
    }
    m.status = 'DONE';
    m.endedAt = s.tick;
    c.emit('WORLD', 'MISSION_DONE', { missionId: m.id, droneId: d.id, type: m.type, signalId: sig.id, ghost });
  } else if (m && m.status === 'ACTIVE') {
    m.status = 'CANCELLED';
    m.endedAt = s.tick;
  }
  goHome(c, d);
}

export function goHome(c: Ctx, d: Drone): void {
  d.missionId = undefined;
  d.state = 'RETURNING';
  d.path = undefined;
  d.holding = false;
  d.holdSince = -1;
  if (isAtHome(d)) {
    d.state = d.battery < 100 ? 'CHARGING' : 'IDLE';
    return;
  }
  requestPath(c, d, d.home);
}

/** Detach a drone from its mission and send it home (respecting a datalink fault). */
export function releaseDrone(c: Ctx, d: Drone): void {
  if (d.state === 'FAULT') {
    d.missionId = undefined;
    d.resumeState = 'RETURNING';
    d.navGoal = { ...d.home };
    d.path = undefined;
    return;
  }
  goHome(c, d);
}

export function crash(c: Ctx, d: Drone, cause: string): void {
  const s = c.s;
  const m = missionOf(c, d);
  if (m && m.status === 'ACTIVE') {
    m.status = 'FAILED';
    m.endedAt = s.tick;
  }
  for (const id of d.carrying ?? []) {
    const v = s.victims.find((x) => x.id === id);
    if (v && v.state === 'CARRIED') v.state = 'TRAPPED';
  }
  if (d.carrying?.length) d.carrying = [];
  d.state = 'LOST';
  d.battery = Math.max(0, d.battery);
  d.missionId = undefined;
  d.path = undefined;
  d.navReqId = undefined;
  d.fault = undefined;
  d.pos = { ...d.pos, y: surfaceAlt(s.grid, d.pos.x, d.pos.z) };
  s.score.crashed++;
  s.pendingNav = s.pendingNav.filter((r) => r.droneId !== d.id);
  for (const a of s.alerts) if (a.droneId === d.id) a.resolved = true;
  c.emit('WORLD', 'DRONE_LOST', { droneId: d.id, cause, pos: d.pos });
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
