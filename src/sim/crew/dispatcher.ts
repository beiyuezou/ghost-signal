/** CREW · Dispatcher: Hungarian assignment of drones to tasks (R5, design 5.7, P3, P10). */
import type { Ctx } from '../ctx';
import { MISSION_KIND, SPECS } from '../drones/drone';
import { batteryOk, roundTripNeed } from '../drones/battery';
import type { Drone, Mission, MissionType, ReasonCode, SosSignal, Vec3, WorldState } from '../types';
import { sectorOf } from '../world/sectors';
import { goalFor } from './goals';
import { hungarian } from './hungarian';
import { estimateCost } from './pathfinding';
import { availableDrones } from './triage';
import { requestPath } from './navigatorClient';

export type TaskType = Exclude<MissionType, 'RETURN'>;
export interface Task {
  signalId: string;
  type: TaskType;
  count: number;
  base: number;
  reasons: ReasonCode[];
}

export const AUTO_DELAY = 30; // 3 s
export const LOCATED_RADIUS = 15;
const HYSTERESIS = 6;

const aliveOf = (s: WorldState, sig: SosSignal) =>
  s.victims.filter((v) => v.signalId === sig.id && (v.state === 'TRAPPED' || v.state === 'SUPPLIED'));

export function effCred(sig: SosSignal): number {
  return sig.suspectedGhost ? sig.credibility * 0.3 : sig.credibility;
}

export function candidateTasks(s: WorldState): Task[] {
  const out: Task[] = [];
  const active = s.missions.filter((m) => m.status === 'ACTIVE');
  for (const sig of s.signals) {
    if ((sig.state !== 'DETECTED' && sig.state !== 'CONFIRMED') || !sig.priority) continue;
    const score = sig.priority.score;
    const mine = active.filter((m) => m.targetSignalId === sig.id);
    const has = (t: MissionType) => mine.some((m) => m.type === t);
    const located = sig.errorRadius <= LOCATED_RADIUS;
    const c = effCred(sig);
    if (sig.state === 'DETECTED' && (c < 0.5 || !located || sig.suspectedGhost)) {
      if (!has('VERIFY'))
        out.push({ signalId: sig.id, type: 'VERIFY', count: 0, base: 30 + 0.5 * Math.min(100, score / Math.max(c, 0.2)), reasons: [{ k: 'lowCred' }] });
      continue;
    }
    if (!located) {
      if (!has('SEARCH')) out.push({ signalId: sig.id, type: 'SEARCH', count: 0, base: 25 + 0.6 * score, reasons: [{ k: 'needLocate' }] });
      continue;
    }
    const confirmed = sig.state === 'CONFIRMED';
    const alive = confirmed ? aliveOf(s, sig) : [];
    const people = confirmed ? alive.length : sig.peopleEstimate;
    const trapped = confirmed ? alive.filter((v) => v.state === 'TRAPPED').length : sig.peopleEstimate;
    if (trapped > 0 && !has('DELIVER')) {
      const healthy = sig.vitalityEstimate > 70 ? 0.6 : 1;
      out.push({ signalId: sig.id, type: 'DELIVER', count: trapped, base: (10 + 0.7 * score) * healthy, reasons: [{ k: 'supply', v: trapped }] });
    }
    const inflight = mine.filter((m) => m.type === 'EXTRACT').length * SPECS.LIFTER.payload;
    const remaining = people - inflight;
    const slots = Math.min(2, Math.ceil(Math.max(0, remaining) / SPECS.LIFTER.payload));
    for (let k = 0; k < slots; k++)
      out.push({ signalId: sig.id, type: 'EXTRACT', count: Math.min(SPECS.LIFTER.payload, remaining - k * SPECS.LIFTER.payload), base: 20 + 1.2 * score, reasons: [{ k: 'extract', v: remaining }] });
  }
  return out;
}

export interface Feasibility {
  ok: boolean;
  reason?: string;
  goal?: Vec3;
  need?: number;
}

/** Constraint check shared by Dispatcher, command validation and the UI (R5.5). */
export function checkFeasible(s: WorldState, d: Drone, sig: SosSignal | undefined, type: TaskType, count = 1): Feasibility {
  if (!sig) return { ok: false, reason: '信号不存在' };
  if (sig.state !== 'DETECTED' && sig.state !== 'CONFIRMED') return { ok: false, reason: '信号已结束' };
  if (MISSION_KIND[type] !== d.kind) return { ok: false, reason: `类型不匹配：需要${kindZh(MISSION_KIND[type])}无人机` };
  if (d.state === 'LOST') return { ok: false, reason: '无人机已坠毁' };
  if (d.state === 'FAULT') return { ok: false, reason: '无人机故障中' };
  if (d.fault?.kind === 'COMMS_LAG') return { ok: false, reason: '通讯延迟，暂不可派遣' };
  if (type !== 'VERIFY' && sig.state === 'DETECTED' && sig.errorRadius > LOCATED_RADIUS)
    return { ok: false, reason: '位置误差过大，需先侦察' };
  const goal = goalFor(s, sig, type);
  if (!goal) return { ok: false, reason: '目标位于禁飞区，暂不可达' };
  const need = roundTripNeed(d, goal, type, count);
  if (!batteryOk(d, goal, type, count)) return { ok: false, reason: `电量不足：需 ${Math.ceil(need * 1.2)}%，剩余 ${Math.floor(d.battery)}%` };
  return { ok: true, goal, need };
}

function kindZh(k: string): string {
  return k === 'SCOUT' ? '侦察' : k === 'COURIER' ? '投送' : '吊运';
}

export const pairKey = (droneId: string, signalId: string, type: string) => `${droneId}|${signalId}|${type}`;

export function stepDispatcher(c: Ctx): void {
  const s = c.s;
  s.vetoes = s.vetoes.filter((v) => v.until > s.tick);
  if (s.tick % 5 === 0) plan(c);
  if (s.mode === 'AUTO') {
    for (const m of s.missions) {
      if (m.status === 'PROPOSED' && s.tick - m.proposedAt >= AUTO_DELAY) activateProposal(c, m, 'DISPATCHER');
    }
  }
}

function plan(c: Ctx): void {
  const s = c.s;
  const drones = availableDrones(s).filter((d) => d.fault?.kind !== 'COMMS_LAG');
  const tasks = candidateTasks(s);
  const sigs = new Map(s.signals.map((x) => [x.id, x]));
  const proposed = s.missions.filter((m) => m.status === 'PROPOSED');
  const vetoed = new Set(s.vetoes.map((v) => v.key));
  const BIG = 1e9;
  const info: (Feasibility & { benefit: number })[][] = [];
  const cost: number[][] = drones.map((d, i) => {
    const row: number[] = [];
    info[i] = [];
    for (const t of tasks) {
      const sig = sigs.get(t.signalId);
      const f = checkFeasible(s, d, sig, t.type, t.count);
      let benefit = -1;
      if (f.ok && f.goal && sig && !vetoed.has(pairKey(d.id, t.signalId, t.type))) {
        const smoke = s.smoke[sectorOf(s.city.size, sig.pos)] as number;
        const p = 1 - (t.type === 'VERIFY' || t.type === 'SEARCH' ? 0.6 : 0.5) * smoke;
        const secs = estimateCost(d.pos, f.goal) / d.speed;
        benefit = t.base * p - 0.25 * secs;
        if (d.state === 'CHARGING' && d.battery < 60) benefit *= 0.8;
        if (proposed.some((m) => m.droneId === d.id && m.targetSignalId === t.signalId && m.type === t.type)) benefit += HYSTERESIS;
      }
      (info[i] as (Feasibility & { benefit: number })[]).push({ ...f, benefit });
      row.push(benefit > 0 ? -benefit : BIG);
    }
    for (let k = 0; k < drones.length; k++) row.push(0); // dummy "stay idle"
    return row;
  });
  const assign = drones.length ? hungarian(cost) : [];
  const keep = new Set<string>();
  assign.forEach((col, i) => {
    if (col < 0 || col >= tasks.length) return;
    const fi = (info[i] as (Feasibility & { benefit: number })[])[col];
    if (!fi || fi.benefit <= 0 || !fi.ok) return;
    const d = drones[i] as Drone;
    const t = tasks[col] as Task;
    const existing = proposed.find((m) => m.droneId === d.id && m.targetSignalId === t.signalId && m.type === t.type);
    const reasons: ReasonCode[] = [
      { k: 'assign', v: d.id },
      { k: 'task', v: t.type },
      ...t.reasons,
      { k: 'eta', v: Math.round(estimateCost(d.pos, fi.goal as Vec3) / d.speed) },
      { k: 'battery', v: Math.max(0, Math.round(d.battery - (fi.need ?? 0))) },
    ];
    if (existing) {
      existing.benefit = Math.round(fi.benefit * 10) / 10;
      existing.reasons = reasons;
      keep.add(existing.id);
      return;
    }
    const m: Mission = {
      id: c.id('M'),
      type: t.type,
      targetSignalId: t.signalId,
      droneId: d.id,
      createdBy: 'CREW',
      status: 'PROPOSED',
      proposedAt: s.tick,
      benefit: Math.round(fi.benefit * 10) / 10,
      reasons,
    };
    s.missions.push(m);
    keep.add(m.id);
    c.emit('DISPATCHER', 'PLAN_PROPOSED', { missionId: m.id, droneId: d.id, signalId: t.signalId, type: t.type, benefit: m.benefit }, reasons);
  });
  s.missions = s.missions.filter((m) => m.status !== 'PROPOSED' || keep.has(m.id));
}

/** Turn a PROPOSED mission into ACTIVE after re-validating constraints. */
export function activateProposal(c: Ctx, m: Mission, source: 'DISPATCHER' | 'PLAYER'): boolean {
  const s = c.s;
  const d = s.drones.find((x) => x.id === m.droneId);
  const sig = s.signals.find((x) => x.id === m.targetSignalId);
  if (!d || m.type === 'RETURN') return false;
  const avail = availableDrones(s).some((x) => x.id === d.id);
  const f = checkFeasible(s, d, sig, m.type, m.type === 'EXTRACT' ? d.payload : 1);
  if (!avail || !f.ok || !f.goal) {
    s.missions = s.missions.filter((x) => x.id !== m.id);
    return false;
  }
  startMission(c, m, d, f, source);
  return true;
}

/** Activate a mission on a drone. `f` must be a successful feasibility check. */
export function startMission(c: Ctx, m: Mission, d: Drone, f: Feasibility, source: 'DISPATCHER' | 'PLAYER'): void {
  const goal = f.goal as Vec3;
  c.emit(
    source,
    'MISSION_ACTIVE',
    { missionId: m.id, droneId: d.id, signalId: m.targetSignalId, type: m.type, battery: Math.round(d.battery * 100) / 100, need: Math.round((f.need ?? 0) * 100) / 100 },
    source === 'PLAYER' ? [{ k: 'playerOverride' }] : m.reasons,
  );
  m.status = 'ACTIVE';
  m.startedAt = c.s.tick;
  m.droneId = d.id;
  d.missionId = m.id;
  d.state = 'EN_ROUTE';
  d.path = undefined;
  d.pathIdx = 0;
  d.holding = false;
  requestPath(c, d, goal);
}
