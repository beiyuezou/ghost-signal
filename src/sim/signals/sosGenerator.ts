/** SOS signal + victim generation (R3.1, R3.2, R1.4). */
import type { Ctx } from '../ctx';
import { SECTOR_SIZE, type Building, type SosSignal, type Vec3, type Victim } from '../types';
import { surfaceAlt } from '../world/voxelGrid';
import { sectorOf } from '../world/sectors';

export interface SitePlan {
  victims: Victim[];
  signal: SosSignal;
}

function dist2(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Random point on top of a building footprint (victims are trapped in rubble). */
export function pointOn(c: Ctx, b: Building): Vec3 {
  const x = b.x + 0.6 + c.rng.next() * (b.w - 1.2);
  const z = b.z + 0.6 + c.rng.next() * (b.d - 1.2);
  return { x, y: surfaceAlt(c.s.grid, x, z), z };
}

function candidates(c: Ctx, damagedOnly: boolean, avoid: ReadonlySet<number>): Building[] {
  const base = c.s.city.base;
  return c.s.city.buildings.filter(
    (b) =>
      (!damagedOnly || (c.s.buildingDamage[b.idx] as number) > 0) &&
      dist2({ x: b.x + b.w / 2, z: b.z + b.d / 2 }, base) > 28 &&
      !avoid.has(b.sector),
  );
}

function makeSignal(c: Ctx, ghost: boolean, victims: Victim[], anchor: Vec3, appearAt: number, errorRadius: number): SosSignal {
  const id = c.id('S');
  const ang = c.rng.next() * Math.PI * 2;
  const r = c.rng.next() * errorRadius * 0.7;
  const size = c.s.city.size * SECTOR_SIZE;
  const pos: Vec3 = {
    x: Math.min(size - 1, Math.max(1, anchor.x + Math.cos(ang) * r)),
    y: 0,
    z: Math.min(size - 1, Math.max(1, anchor.z + Math.sin(ang) * r)),
  };
  for (const v of victims) v.signalId = id;
  const n = victims.length;
  const people = ghost ? c.rng.int(1, 4) : Math.max(1, n + c.rng.int(-1, 1));
  return {
    id,
    pos,
    errorRadius,
    strength: ghost ? c.rng.range(0.25, 0.9) : c.rng.range(0.3, 1),
    credibility: ghost ? c.rng.range(0.3, 0.85) : c.rng.range(0.35, 0.95),
    isGhost: ghost,
    state: 'HIDDEN',
    victimIds: victims.map((v) => v.id),
    appearAt,
    firstSeen: -1,
    lastSwept: -1,
    peopleEstimate: people,
    vitalityEstimate: ghost ? c.rng.range(45, 100) : Math.min(...victims.map((v) => v.vitality)),
    suspectedGhost: false,
    origin: 'SCHEDULE',
  };
}

function makeVictims(c: Ctx, b: Building, count: number): Victim[] {
  const out: Victim[] = [];
  for (let i = 0; i < count; i++) {
    const pos = pointOn(c, b);
    out.push({
      id: c.id('V'),
      pos,
      sector: sectorOf(c.s.city.size, pos),
      vitality: Math.round(c.rng.range(50, 100)),
      state: 'TRAPPED',
      signalId: '',
    });
  }
  return out;
}

/** Build the full level signal schedule (real sites + ghosts). */
export function buildSignals(c: Ctx): SitePlan[] {
  const cfg = c.s.config;
  const nReal = cfg.sites;
  const nGhost = Math.round((nReal * cfg.ghostRatio) / (1 - cfg.ghostRatio));
  const kinds: boolean[] = [...new Array<boolean>(nReal).fill(false), ...new Array<boolean>(nGhost).fill(true)];
  // shuffle but keep the first signal real
  for (let i = kinds.length - 1; i > 1; i--) {
    const j = 1 + Math.floor(c.rng.next() * i);
    const t = kinds[i] as boolean;
    kinds[i] = kinds[j] as boolean;
    kinds[j] = t;
  }

  // appearance times
  const times: number[] = [];
  let t = cfg.signalPacing.firstAt;
  for (let i = 0; i < kinds.length; i++) {
    times.push(Math.round(t));
    const mult = cfg.endless ? Math.max(0.35, Math.pow(0.97, i)) : 1;
    t += c.rng.int(cfg.signalPacing.interval[0], cfg.signalPacing.interval[1]) * mult;
  }
  if (!cfg.endless) {
    const last = Math.max(cfg.signalPacing.firstAt + 1, cfg.durationTicks - 1200);
    const maxT = times[times.length - 1] as number;
    if (maxT > last) {
      const f0 = cfg.signalPacing.firstAt;
      for (let i = 0; i < times.length; i++) times[i] = Math.round(f0 + (((times[i] as number) - f0) * (last - f0)) / (maxT - f0));
    }
  }

  const used = new Set<number>();
  const plans: SitePlan[] = [];
  kinds.forEach((ghost, i) => {
    const appearAt = times[i] as number;
    let pool = candidates(c, c.rng.chance(0.85), used);
    if (pool.length === 0) pool = candidates(c, false, new Set());
    let b = c.rng.pick(pool);
    if (cfg.tutorial && i === 0) {
      const base = c.s.city.base;
      const near = candidates(c, true, used)
        .map((x) => ({ x, d: dist2({ x: x.x + x.w / 2, z: x.z + x.d / 2 }, base) }))
        .filter((o) => o.d > 30 && o.d < 75)
        .sort((p, q) => p.d - q.d || p.x.idx - q.x.idx);
      if (near[0]) b = near[0].x;
    }
    used.add(b.sector);
    const victims = ghost ? [] : makeVictims(c, b, c.rng.int(cfg.victimsPerSite[0], cfg.victimsPerSite[1]));
    const anchor = ghost ? pointOn(c, b) : centroid(victims);
    const err = cfg.tutorial && i === 0 ? 9 : Math.round(c.rng.range(5, 35));
    const sig = makeSignal(c, ghost, victims, anchor, appearAt, err);
    if (cfg.tutorial && i === 0) sig.credibility = 0.42;
    plans.push({ victims, signal: sig });
  });
  return plans;
}

/** New trapped people after a collapse (R2.2 / 5.9). */
export function spawnCollapseSignal(c: Ctx, b: Building): SitePlan {
  const ghost = c.s.config.ghostRatio > 0 && c.rng.chance(0.1);
  const victims = ghost ? [] : makeVictims(c, b, c.rng.int(1, 3));
  const anchor = ghost ? pointOn(c, b) : centroid(victims);
  const sig = makeSignal(c, ghost, victims, anchor, c.s.tick + 5, Math.round(c.rng.range(6, 20)));
  sig.origin = 'COLLAPSE';
  return { victims, signal: sig };
}

export function centroid(vs: readonly { pos: Vec3 }[]): Vec3 {
  if (vs.length === 0) return { x: 0, y: 0, z: 0 };
  const s = vs.reduce((a, v) => ({ x: a.x + v.pos.x, y: a.y + v.pos.y, z: a.z + v.pos.z }), { x: 0, y: 0, z: 0 });
  return { x: s.x / vs.length, y: s.y / vs.length, z: s.z / vs.length };
}
