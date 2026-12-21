/**
 * Player piloting (R23): take over a drone or drive a ground unit with WASD. The keyboard state
 * arrives as PILOT_INPUT commands (only when it changes) and is applied every tick here, so a
 * piloted run replays exactly from the black box like any other game.
 * No trigonometry: headings are unit vectors rotated with a small-angle step and renormalised.
 */
import type { LevelConfig } from '../../config/levelSchema';
import { DEFAULT_UNITS } from '../../config/levelSchema';
import type { Ctx } from '../ctx';
import { SPECS, HOVER_DRAIN } from '../drones/drone';
import { goHome } from '../drones/motion';
import { reveal } from '../signals/ghost';
import {
  MAX_ALT,
  SECTOR_SIZE,
  SectorKind,
  TICK_MS,
  VOXEL,
  type CityModel,
  type Drone,
  type Heading,
  type PilotActionKind,
  type PilotInput,
  type PilotState,
  type PilotTarget,
  type SosSignal,
  type Unit,
  type UnitKind,
  type Vec3,
  type Victim,
  type WorldState,
} from '../types';
import { colIndex, isNoFly, surfaceAlt, toVoxel, voxelKey } from '../world/voxelGrid';
import { ACT_MAX_SPEED, BASE_RADIUS, DRONE_CAPS, DRONE_PILOT, RECOVER_TICKS, UNIT_PREFIX, UNIT_SPECS, type VehicleSpec } from './specs';

const DT = TICK_MS / 1000;
const SUB = 3;

export const NEUTRAL: PilotInput = { throttle: 0, steer: 0, lift: 0, boost: false, brake: false };

export function emptyPilot(): PilotState {
  return { target: null, input: NEUTRAL, action: null, used: false, stats: { verified: 0, supplied: 0, extracted: 0 } };
}

/** Ground units parked in a row at the south edge of the base. Uses no RNG. */
export function createUnits(cfg: LevelConfig, city: CityModel): Unit[] {
  const counts = cfg.units ?? DEFAULT_UNITS;
  const lanes: [UnitKind, number][] = [
    ['WALKER', -6],
    ['BIKE', -1],
    ['CAR', 5],
  ];
  const out: Unit[] = [];
  for (const [kind, dx] of lanes) {
    for (let i = 0; i < counts[kind]; i++) {
      const home = { x: city.base.x + dx, y: 0, z: city.base.z + 8.5 - i * 2.6 };
      out.push({ id: `${UNIT_PREFIX[kind]}-${i + 1}`, kind, pos: { ...home }, home, heading: { x: 0, z: 1 }, speed: 0, health: 100, kits: UNIT_SPECS[kind].kits, carrying: [], state: 'READY', downUntil: 0 });
    }
  }
  return out;
}

// ---------- queries (pure, also used by the HUD) ----------

export type PilotEntity = { kind: 'drone'; d: Drone } | { kind: 'unit'; u: Unit };

export function pilotEntity(s: WorldState, target: PilotTarget | null = s.pilot.target): PilotEntity | null {
  if (!target) return null;
  if (target.kind === 'drone') {
    const d = s.drones.find((x) => x.id === target.id);
    return d ? { kind: 'drone', d } : null;
  }
  const u = s.units.find((x) => x.id === target.id);
  return u ? { kind: 'unit', u } : null;
}

export interface Caps {
  verify: boolean;
  kits: number;
  maxKits: number;
  carry: number;
  carrying: number;
  reach: number;
  ticks: Record<PilotActionKind, number>;
}

export function capsOf(e: PilotEntity): Caps {
  if (e.kind === 'unit') {
    const sp = UNIT_SPECS[e.u.kind];
    return { verify: sp.verify, kits: e.u.kits, maxKits: sp.kits, carry: sp.carry, carrying: e.u.carrying.length, reach: sp.reach, ticks: { VERIFY: sp.verifyTicks, DELIVER: sp.deliverTicks, PICKUP: sp.pickupTicks } };
  }
  const k = DRONE_CAPS[e.d.kind];
  return { verify: k.verify, kits: e.d.kits ?? k.kits, maxKits: k.kits, carry: k.carry, carrying: e.d.carrying?.length ?? 0, reach: DRONE_PILOT.reach, ticks: { VERIFY: k.verifyTicks, DELIVER: k.deliverTicks, PICKUP: k.pickupTicks } };
}

const pos2 = (e: PilotEntity): Vec3 => (e.kind === 'unit' ? e.u.pos : e.d.pos);
export const speedOf = (e: PilotEntity): number => (e.kind === 'unit' ? e.u.speed : (e.d.vel ?? 0));
const hd = (a: Vec3, b: Vec3): number => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z));

export interface PilotOption {
  kind: PilotActionKind;
  signalId: string;
  dist: number;
}

const alive = (v: Victim): boolean => v.state === 'TRAPPED' || v.state === 'SUPPLIED';

/** What pressing E would do right now (best option first), ignoring speed. */
export function pilotOptions(s: WorldState): PilotOption[] {
  const e = pilotEntity(s);
  if (!e) return [];
  if (e.kind === 'drone' && e.d.pos.y - surfaceAlt(s.grid, e.d.pos.x, e.d.pos.z) > DRONE_PILOT.actAlt) return [];
  const caps = capsOf(e);
  const p = pos2(e);
  const out: PilotOption[] = [];
  const victimsOf = new Map<string, Victim[]>();
  for (const v of s.victims) {
    const l = victimsOf.get(v.signalId) ?? [];
    l.push(v);
    victimsOf.set(v.signalId, l);
  }
  const near = (sig: SosSignal, pred: (v: Victim) => boolean): number => {
    let best = Infinity;
    for (const v of victimsOf.get(sig.id) ?? []) if (pred(v)) best = Math.min(best, hd(v.pos, p));
    return best;
  };
  for (const sig of s.signals) {
    if (sig.firstSeen < 0) continue;
    if (sig.state === 'DETECTED' && caps.verify) {
      const d = hd(sig.pos, p);
      if (d <= sig.errorRadius + caps.reach) out.push({ kind: 'VERIFY', signalId: sig.id, dist: d });
    } else if (sig.state === 'CONFIRMED') {
      if (caps.carry > caps.carrying) {
        const d = near(sig, alive);
        if (d <= caps.reach) out.push({ kind: 'PICKUP', signalId: sig.id, dist: d });
      }
      if (caps.kits > 0) {
        const d = near(sig, (v) => v.state === 'TRAPPED');
        if (d <= caps.reach) out.push({ kind: 'DELIVER', signalId: sig.id, dist: d });
      }
    }
  }
  const rank: Record<PilotActionKind, number> = { PICKUP: 0, DELIVER: 1, VERIFY: 2 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.dist - b.dist || (a.signalId < b.signalId ? -1 : 1));
}

/** Validation for the PILOT_* commands; null = ok, otherwise a reason (zh). */
export function validatePilot(s: WorldState, cmd: { t: 'PILOT_TAKE'; target: PilotTarget } | { t: 'PILOT_RELEASE' } | { t: 'PILOT_INPUT'; input: PilotInput } | { t: 'PILOT_ACT' }): string | null {
  switch (cmd.t) {
    case 'PILOT_TAKE': {
      const t = cmd.target;
      if (!t || (t.kind !== 'drone' && t.kind !== 'unit') || typeof t.id !== 'string') return '目标无效';
      const cur = s.pilot.target;
      if (cur && cur.kind === t.kind && cur.id === t.id) return '已在驾驶';
      const e = pilotEntity(s, t);
      if (!e) return '目标不存在';
      if (e.kind === 'drone') {
        if (e.d.state === 'LOST') return '无人机已失联';
        if (e.d.state === 'FAULT') return '数据链中断，需先重连';
      } else if (e.u.state !== 'READY') return '队员正在基地休整';
      return null;
    }
    case 'PILOT_RELEASE':
      return s.pilot.target ? null : '没有在驾驶';
    case 'PILOT_INPUT': {
      if (!s.pilot.target) return '没有在驾驶';
      const i = cmd.input;
      const tri = (v: unknown) => v === -1 || v === 0 || v === 1;
      return i && tri(i.throttle) && tri(i.steer) && tri(i.lift) && typeof i.boost === 'boolean' && typeof i.brake === 'boolean' ? null : '输入无效';
    }
    case 'PILOT_ACT': {
      const e = pilotEntity(s);
      if (!e) return '没有在驾驶';
      if (s.pilot.action) return '正在执行';
      if (Math.abs(speedOf(e)) > ACT_MAX_SPEED) return '请先停下（X）';
      return pilotOptions(s).length ? null : '附近没有可执行的目标';
    }
  }
}

// ---------- commands ----------

export function takeControl(c: Ctx, target: PilotTarget): void {
  const s = c.s;
  if (s.pilot.target) releaseControl(c, 'SWITCH');
  const e = pilotEntity(s, target);
  if (!e) return;
  s.pilot = { ...s.pilot, target, input: NEUTRAL, action: null, used: true };
  if (e.kind === 'drone') {
    const d = e.d;
    const m = d.missionId ? s.missions.find((x) => x.id === d.missionId) : undefined;
    if (m && m.status === 'ACTIVE') {
      m.status = 'CANCELLED';
      m.endedAt = s.tick;
      c.emit('DISPATCHER', 'MISSION_CANCELLED', { missionId: m.id, droneId: d.id, signalId: m.targetSignalId ?? null, state: 'PILOTED' });
    }
    s.missions = s.missions.filter((x) => !(x.status === 'PROPOSED' && x.droneId === d.id));
    s.pendingNav = s.pendingNav.filter((r) => r.droneId !== d.id);
    d.missionId = undefined;
    d.state = 'MANUAL';
    d.path = undefined;
    d.navReqId = undefined;
    d.navGoal = undefined;
    d.holding = false;
    d.holdSince = -1;
    d.yieldTicks = 0;
    d.vel = 0;
    if (!d.heading) d.heading = towardCentre(s, d.pos);
    if (d.kits === undefined) d.kits = DRONE_CAPS[d.kind].kits;
    if (!d.carrying) d.carrying = [];
    for (const a of s.alerts) if (a.droneId === d.id) a.resolved = true;
  } else {
    e.u.speed = 0;
  }
  c.emit('PLAYER', 'PILOT_TAKEN', { kind: target.kind, id: target.id });
}

export function releaseControl(c: Ctx, why: 'PLAYER' | 'SWITCH' | 'LOST' | 'DOWN'): void {
  const s = c.s;
  const t = s.pilot.target;
  if (!t) return;
  const e = pilotEntity(s, t);
  s.pilot = { ...s.pilot, target: null, input: NEUTRAL, action: null };
  if (e?.kind === 'drone' && e.d.state === 'MANUAL') {
    e.d.vel = 0;
    goHome(c, e.d); // CREW flies it back to its pad (and lands any passenger there)
  } else if (e?.kind === 'unit') e.u.speed = 0;
  c.emit(why === 'PLAYER' || why === 'SWITCH' ? 'PLAYER' : 'WORLD', 'PILOT_RELEASED', { kind: t.kind, id: t.id, why });
}

export function setInput(c: Ctx, input: PilotInput): void {
  c.s.pilot = { ...c.s.pilot, input: { throttle: input.throttle, steer: input.steer, lift: input.lift, boost: input.boost, brake: input.brake } };
}

export function startAction(c: Ctx): void {
  const s = c.s;
  const opt = pilotOptions(s)[0];
  const e = pilotEntity(s);
  if (!opt || !e) return;
  const ticks = capsOf(e).ticks[opt.kind];
  s.pilot = { ...s.pilot, action: { kind: opt.kind, signalId: opt.signalId, startedAt: s.tick, until: s.tick + ticks } };
  c.emit('PLAYER', 'PILOT_ACTION', { kind: opt.kind, signalId: opt.signalId, by: s.pilot.target?.id ?? null, ticks });
}

// ---------- per tick ----------

export function stepPilot(c: Ctx): void {
  const s = c.s;
  if (!s.pilot.used) return;
  for (const u of s.units) if (u.state === 'DOWN' && s.tick >= u.downUntil) recover(c, u);
  const e = pilotEntity(s);
  if (e) {
    if (e.kind === 'drone') {
      if (e.d.state !== 'MANUAL') releaseControl(c, 'LOST');
      else flyDrone(c, e.d);
    } else if (e.u.state === 'READY') driveUnit(c, e.u);
    else releaseControl(c, 'DOWN');
    progressAction(c);
  }
  // anyone carrying people or short of medicine who is back at base: unload and restock
  for (const u of s.units) if (u.state === 'READY') atBase(c, { kind: 'unit', u });
  for (const d of s.drones) if (d.state === 'MANUAL' || (d.carrying && d.carrying.length)) atBase(c, { kind: 'drone', d });
}

function towardCentre(s: WorldState, p: Vec3): Heading {
  const c = (s.city.size * SECTOR_SIZE) / 2;
  return norm({ x: c - p.x, z: c - p.z }) ?? { x: 0, z: -1 };
}

function norm(h: Heading): Heading | null {
  const l = Math.sqrt(h.x * h.x + h.z * h.z);
  return l > 1e-9 ? { x: h.x / l, z: h.z / l } : null;
}

/** Rotate by `a` radians (small) toward the right of the heading: right = (−z, x). */
function turn(h: Heading, a: number): Heading {
  return norm({ x: h.x - h.z * a, z: h.z + h.x * a }) ?? h;
}

function approach(v: number, target: number, rate: number): number {
  return v < target ? Math.min(target, v + rate) : Math.max(target, v - rate);
}

/** Longitudinal speed update shared by every vehicle. */
function throttle(v: number, i: PilotInput, top: number, rev: number, accel: number, brake: number, drag: number): number {
  if (i.brake) return approach(v, 0, brake * DT * 1.5);
  if (i.throttle > 0) return v < 0 ? approach(v, 0, brake * DT) : approach(v, top, accel * DT);
  if (i.throttle < 0) return v > 0.05 ? approach(v, 0, brake * DT) : approach(v, -rev, accel * 0.6 * DT);
  // over the limit after releasing boost: ease down
  return approach(v, 0, drag * DT);
}

interface Ground {
  ok: boolean;
  y: number;
  offroad: boolean;
}

function groundAt(s: WorldState, sp: VehicleSpec, kind: UnitKind, x: number, z: number): Ground {
  const W = s.city.size * SECTOR_SIZE;
  const bad = { ok: false, y: 0, offroad: true };
  if (x < 0.5 || z < 0.5 || x > W - 0.5 || z > W - 0.5) return bad;
  const k = s.city.sectorKinds[Math.floor(z / SECTOR_SIZE) * s.city.size + Math.floor(x / SECTOR_SIZE)];
  if (k === SectorKind.RIVER) return bad;
  const layers = s.grid.solid[colIndex(s.grid, Math.floor(x / VOXEL), Math.floor(z / VOXEL))] as number;
  if (layers > sp.climb) return bad;
  return { ok: true, y: kind === 'WALKER' ? layers * VOXEL : 0, offroad: k !== SectorKind.ROAD && k !== SectorKind.BASE };
}

function footprintOk(s: WorldState, u: Unit, sp: VehicleSpec, x: number, z: number, h: Heading): Ground {
  const c = groundAt(s, sp, u.kind, x, z);
  if (!c.ok) return c;
  const rx = -h.z * sp.radius;
  const rz = h.x * sp.radius;
  const fx = h.x * sp.length;
  const fz = h.z * sp.length;
  const pts: [number, number][] = [
    [x + fx, z + fz],
    [x - fx, z - fz],
    [x + rx, z + rz],
    [x - rx, z - rz],
  ];
  for (const [px, pz] of pts) if (!groundAt(s, sp, u.kind, px, pz).ok) return { ok: false, y: c.y, offroad: c.offroad };
  return c;
}

function driveUnit(c: Ctx, u: Unit): void {
  const s = c.s;
  const sp = UNIT_SPECS[u.kind];
  const i = s.pilot.input;
  const here = groundAt(s, sp, u.kind, u.pos.x, u.pos.z);
  const cap = here.offroad ? sp.offroad : 1;
  const top = (i.boost ? sp.boost : sp.max) * cap;
  u.speed = throttle(u.speed, i, top, sp.reverse, sp.accel, sp.brake, sp.drag);
  if (u.speed > top) u.speed = approach(u.speed, top, sp.brake * DT);

  const yaw = sp.turnK > 0 ? Math.min(sp.turn, Math.abs(u.speed) * sp.turnK) * (u.speed < 0 ? -1 : 1) : sp.turn;
  let bumped = false;
  for (let k = 0; k < SUB; k++) {
    if (i.steer !== 0) u.heading = turn(u.heading, (i.steer * yaw * DT) / SUB);
    const step = (u.speed * DT) / SUB;
    if (Math.abs(step) < 1e-6) continue;
    const nx = u.pos.x + u.heading.x * step;
    const nz = u.pos.z + u.heading.z * step;
    const full = footprintOk(s, u, sp, nx, nz, u.heading);
    if (full.ok) {
      u.pos = { x: nx, y: full.y, z: nz };
      continue;
    }
    // slide along whichever axis is free
    const ax = footprintOk(s, u, sp, nx, u.pos.z, u.heading);
    const az = ax.ok ? ax : footprintOk(s, u, sp, u.pos.x, nz, u.heading);
    if (ax.ok) u.pos = { x: nx, y: ax.y, z: u.pos.z };
    else if (az.ok) u.pos = { x: u.pos.x, y: az.y, z: nz };
    else bumped = true;
    u.speed *= 0.55;
  }
  if (bumped) {
    const hard = Math.abs(u.speed) > 0 ? Math.abs(u.speed) : 0;
    if (u.kind === 'CAR' && hard > 3) u.health = Math.max(0, u.health - (hard - 3) * 2);
    u.speed = -u.speed * 0.2;
  }
  u.speed = Math.round(u.speed * 1e4) / 1e4;
  hazards(c, u, sp);
}

function hazards(c: Ctx, u: Unit, sp: VehicleSpec): void {
  const s = c.s;
  const sec = Math.floor(u.pos.z / SECTOR_SIZE) * s.city.size + Math.floor(u.pos.x / SECTOR_SIZE);
  const fire = (s.fire[sec] as number) ?? 0;
  const smoke = (s.smoke[sec] as number) ?? 0;
  let dmg = 0;
  if (fire > 0.3) dmg += fire * sp.fireDmg;
  if (u.kind === 'WALKER' && smoke > 0.6) dmg += 0.15;
  if (dmg > 0) u.health = Math.max(0, Math.round((u.health - dmg) * 1e4) / 1e4);
  if (u.health <= 0) down(c, u, fire > 0.3 ? 'FIRE' : 'SMOKE');
}

function down(c: Ctx, u: Unit, cause: string): void {
  const s = c.s;
  for (const id of u.carrying) {
    const v = s.victims.find((x) => x.id === id);
    if (v && v.state === 'CARRIED') v.state = 'TRAPPED';
  }
  u.carrying = [];
  u.state = 'DOWN';
  u.speed = 0;
  u.downUntil = s.tick + RECOVER_TICKS;
  s.score.crashed++;
  c.emit('WORLD', 'UNIT_DOWN', { unitId: u.id, cause, pos: u.pos });
  if (s.pilot.target?.kind === 'unit' && s.pilot.target.id === u.id) releaseControl(c, 'DOWN');
}

function recover(c: Ctx, u: Unit): void {
  u.state = 'READY';
  u.pos = { ...u.home };
  u.heading = { x: 0, z: 1 };
  u.health = 100;
  u.kits = UNIT_SPECS[u.kind].kits;
  c.emit('WORLD', 'UNIT_RECOVERED', { unitId: u.id });
}

function droneBlocked(s: WorldState, x: number, y: number, z: number, occupied: ReadonlySet<number>): boolean {
  const W = s.city.size * SECTOR_SIZE;
  if (x < 1 || z < 1 || x > W - 1 || z > W - 1) return true;
  const [ox, oy, oz] = toVoxel({ x, y, z });
  if (occupied.has(voxelKey(s.grid, ox, oy, oz))) return true;
  const r = DRONE_PILOT.radius;
  const pts: [number, number][] = [
    [x, z],
    [x + r, z],
    [x - r, z],
    [x, z + r],
    [x, z - r],
  ];
  const vy = Math.floor(y / VOXEL);
  for (const [px, pz] of pts) {
    const col = colIndex(s.grid, Math.floor(px / VOXEL), Math.floor(pz / VOXEL));
    if (vy < (s.grid.solid[col] as number)) return true;
  }
  return false;
}

function flyDrone(c: Ctx, d: Drone): void {
  const s = c.s;
  const i = s.pilot.input;
  const spec = SPECS[d.kind];
  const P = DRONE_PILOT;
  const top = spec.speed * (i.boost ? P.boostMul : 1);
  let v = throttle(d.vel ?? 0, i, top, P.reverse, P.accel, P.brake, P.drag);
  if (v > top) v = approach(v, top, P.brake * DT);
  const vy = i.brake ? 0 : i.lift * P.climb;
  let h = d.heading ?? { x: 0, z: -1 };
  let pos = d.pos;
  // never share a voxel with another drone (P5): their voxels count as solid
  const occupied = new Set<number>();
  for (const o of s.drones) {
    if (o.id === d.id || o.state === 'LOST') continue;
    const [ox, oy, oz] = toVoxel(o.pos);
    occupied.add(voxelKey(s.grid, ox, oy, oz));
  }
  let moved = 0;
  let bumped = false;
  for (let k = 0; k < SUB; k++) {
    if (i.steer !== 0) h = turn(h, (i.steer * P.turn * DT) / SUB);
    const sx = (h.x * v * DT) / SUB;
    const sz = (h.z * v * DT) / SUB;
    const sy = (vy * DT) / SUB;
    const ny = Math.min(MAX_ALT - 2, Math.max(2, pos.y + sy));
    const tries: Vec3[] = [
      { x: pos.x + sx, y: ny, z: pos.z + sz },
      { x: pos.x + sx, y: pos.y, z: pos.z + sz },
      { x: pos.x + sx, y: pos.y, z: pos.z },
      { x: pos.x, y: pos.y, z: pos.z + sz },
      { x: pos.x, y: ny, z: pos.z },
    ];
    const ok = tries.find((t) => !droneBlocked(s, t.x, t.y, t.z, occupied));
    if (!ok) {
      bumped = true;
      continue;
    }
    moved += Math.sqrt((ok.x - pos.x) * (ok.x - pos.x) + (ok.y - pos.y) * (ok.y - pos.y) + (ok.z - pos.z) * (ok.z - pos.z));
    if (ok !== tries[0] && (sx !== 0 || sz !== 0)) bumped = true;
    pos = ok;
  }
  if (bumped && Math.abs(v) > 6) d.battery -= 0.5;
  if (bumped) v *= 0.4;
  d.pos = pos;
  d.heading = h;
  d.vel = Math.round(v * 1e4) / 1e4;
  d.distance += moved;
  d.battery -= HOVER_DRAIN + moved * spec.drainPerMetre;
  const [vx, vyy, vz] = toVoxel(pos);
  if (isNoFly(s.grid, vx, vyy, vz)) d.battery -= P.noFlyDrain;
  // battery ≤ 0 is handled by stepDrones (crash)
}

function progressAction(c: Ctx): void {
  const s = c.s;
  const a = s.pilot.action;
  const e = pilotEntity(s);
  if (!a || !e) return;
  const sig = s.signals.find((x) => x.id === a.signalId);
  const stillThere = pilotOptions(s).some((o) => o.kind === a.kind && o.signalId === a.signalId);
  if (!sig || Math.abs(speedOf(e)) > ACT_MAX_SPEED || !stillThere) {
    s.pilot = { ...s.pilot, action: null };
    c.emit('WORLD', 'PILOT_ACTION_CANCELLED', { kind: a.kind, signalId: a.signalId });
    return;
  }
  if (s.tick < a.until) return;
  s.pilot = { ...s.pilot, action: null };
  const by = e.kind === 'unit' ? e.u.id : e.d.id;
  const p = pos2(e);
  const caps = capsOf(e);
  const reachable = (v: Victim) => hd(v.pos, p) <= caps.reach;
  const byVitality = (x: Victim, y: Victim) => x.vitality - y.vitality || (x.id < y.id ? -1 : 1);
  if (a.kind === 'VERIFY') {
    const ghost = reveal(c, sig, 'DRONE', true);
    s.pilot = { ...s.pilot, stats: { ...s.pilot.stats, verified: s.pilot.stats.verified + 1 } };
    c.emit('WORLD', 'PILOT_VERIFIED', { signalId: sig.id, by, ghost });
  } else if (a.kind === 'DELIVER') {
    const vs = s.victims.filter((v) => v.signalId === sig.id && v.state === 'TRAPPED' && reachable(v)).sort(byVitality).slice(0, caps.kits);
    for (const v of vs) {
      v.state = 'SUPPLIED';
      c.emit('WORLD', 'VICTIM_SUPPLIED', { victimId: v.id, signalId: sig.id, droneId: by, byPilot: true });
    }
    if (e.kind === 'unit') e.u.kits -= vs.length;
    else e.d.kits = (e.d.kits ?? 0) - vs.length;
    s.pilot = { ...s.pilot, stats: { ...s.pilot.stats, supplied: s.pilot.stats.supplied + vs.length } };
  } else {
    const vs = s.victims.filter((v) => v.signalId === sig.id && alive(v) && reachable(v)).sort(byVitality).slice(0, caps.carry - caps.carrying);
    for (const v of vs) {
      v.state = 'CARRIED';
      c.emit('WORLD', 'VICTIM_PICKED_UP', { victimId: v.id, signalId: sig.id, by });
    }
    const ids = vs.map((v) => v.id);
    if (e.kind === 'unit') e.u.carrying = [...e.u.carrying, ...ids];
    else e.d.carrying = [...(e.d.carrying ?? []), ...ids];
  }
}

/** Unload passengers (they count as rescued) and restock medicine when back at base. */
function atBase(c: Ctx, e: PilotEntity): void {
  const s = c.s;
  const p = pos2(e);
  if (hd(p, s.city.base) > BASE_RADIUS) return;
  if (e.kind === 'drone' && p.y - surfaceAlt(s.grid, p.x, p.z) > 20) return;
  const carrying = e.kind === 'unit' ? e.u.carrying : (e.d.carrying ?? []);
  if (carrying.length) {
    const by = e.kind === 'unit' ? e.u.id : e.d.id;
    unload(c, carrying, by);
    if (e.kind === 'unit') e.u.carrying = [];
    else e.d.carrying = [];
  }
  const caps = capsOf(e);
  if (caps.kits < caps.maxKits && Math.abs(speedOf(e)) <= ACT_MAX_SPEED) {
    if (e.kind === 'unit') e.u.kits = caps.maxKits;
    else e.d.kits = caps.maxKits;
    c.emit('WORLD', 'PILOT_RESUPPLIED', { id: e.kind === 'unit' ? e.u.id : e.d.id, kits: caps.maxKits });
  }
}

/** Passengers reach the base: rescued. Shared with drones that CREW flies home after a release. */
export function unload(c: Ctx, ids: readonly string[], by: string): void {
  const s = c.s;
  for (const id of ids) {
    const v = s.victims.find((x) => x.id === id);
    if (!v || v.state !== 'CARRIED') continue;
    v.state = 'EXTRACTED';
    v.extractedAt = s.tick;
    v.extractedVitality = Math.round(v.vitality);
    s.score.rescued++;
    s.score.vitalityBonus += v.extractedVitality * 0.5;
    s.pilot = { ...s.pilot, stats: { ...s.pilot.stats, extracted: s.pilot.stats.extracted + 1 } };
    c.emit('WORLD', 'VICTIM_EXTRACTED', { victimId: v.id, signalId: v.signalId, droneId: by, vitality: v.extractedVitality, pos: v.pos, byPilot: true });
  }
}

/** Passengers of a crashed drone are back where they were (still trapped). */
export function dropPassengers(c: Ctx, ids: readonly string[]): void {
  for (const id of ids) {
    const v = c.s.victims.find((x) => x.id === id);
    if (v && v.state === 'CARRIED') v.state = 'TRAPPED';
  }
}
