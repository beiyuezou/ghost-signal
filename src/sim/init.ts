/** World creation: city, grid, signals, victims, fires, fleet + reachability check (R1). */
import type { LevelConfig } from '../config/levelSchema';
import { closeCtx, makeCtx } from './ctx';
import { createDrone } from './drones/drone';
import { createUnits, emptyPilot } from './pilot/pilot';
import { goalFor } from './crew/goals';
import { planPath } from './crew/pathfinding';
import { ignite } from './hazards/fire';
import { deriveSeed } from './rng';
import { emptyScore } from './scoring';
import { buildSignals, centroid, pointOn } from './signals/sosGenerator';
import { SectorKind, type BlackBoxEvent, type Building, type DroneKind, type SosSignal, type Victim, type WorldState } from './types';
import { generateCity } from './world/cityGen';
import { sectorOf, updateNoFly } from './world/sectors';
import { createGrid } from './world/voxelGrid';

export interface CreatedWorld {
  state: WorldState;
  events: BlackBoxEvent[];
}

const MAX_REPLACE = 20;
const MAX_ATTEMPTS = 5;

/**
 * Build a world. `variant` selects an alternative city for the same player seed (used by the
 * fairness check, see sim/fairness.ts); variant 0 is the original layout for that seed.
 */
export function createWorld(seed: number, cfg: LevelConfig, variant = 0): CreatedWorld {
  return generate(seed, cfg, variant, 0);
}

function generate(seed: number, cfg: LevelConfig, variant: number, attempt: number): CreatedWorld {
  const base = variant === 0 ? seed >>> 0 : deriveSeed(seed, 0xfa17 + variant);
  const citySeed = (base + attempt * 7919) >>> 0;
  const { city, damage, solid } = generateCity(citySeed, cfg);
  const grid = createGrid(cfg.gridSize, solid);
  const n = cfg.gridSize * cfg.gridSize;
  const s: WorldState = {
    tick: 0,
    seed,
    variant,
    levelId: cfg.id,
    config: cfg,
    city,
    grid,
    rngState: deriveSeed(citySeed, 0x5eed),
    seq: 0,
    idCounter: 1,
    fire: new Array<number>(n).fill(0),
    fuel: [...city.initialFuel],
    smoke: new Array<number>(n).fill(0),
    buildingDamage: damage,
    hazards: [],
    signals: [],
    victims: [],
    drones: [],
    units: createUnits(cfg, city),
    pilot: emptyPilot(),
    missions: [],
    alerts: [],
    wind: { dir: 0, speed: 0 },
    score: emptyScore(),
    status: 'running',
    mode: cfg.defaultMode,
    pendingNav: [],
    lastThermalTick: -1000,
    nextAftershock: cfg.aftershocks.firstAt,
    aftershocksDone: 0,
    nextWindShift: Math.round((cfg.durationTicks > 0 ? cfg.durationTicks : 9000) / (cfg.wind.shifts + 1)),
    windShiftsDone: 0,
    lastShake: { tick: -1000, magnitude: 0 },
    vetoes: [],
    lastFireLog: 0,
    pendingIgnitions: [],
    endedAt: -1,
  };
  const c = makeCtx(s);
  s.wind = { dir: Math.round(c.rng.next() * Math.PI * 2 * 1000) / 1000, speed: Math.round(c.rng.range(cfg.wind.speed[0], cfg.wind.speed[1]) * 10) / 10 };

  for (const plan of buildSignals(c)) {
    s.signals.push(plan.signal);
    s.victims.push(...plan.victims);
  }

  // initial fires away from victims and base
  const victimSectors = new Set(s.victims.map((v) => v.sector));
  const bx = city.baseSector % cfg.gridSize;
  const bz = Math.floor(city.baseSector / cfg.gridSize);
  const pool = city.sectorKinds
    .map((k, i) => (k === SectorKind.BLOCK ? i : -1))
    .filter((i) => {
      if (i < 0 || victimSectors.has(i)) return false;
      const x = i % cfg.gridSize;
      const z = Math.floor(i / cfg.gridSize);
      return Math.max(Math.abs(x - bx), Math.abs(z - bz)) > 3;
    });
  for (let k = 0; k < cfg.initialFires && pool.length; k++) {
    const i = pool.splice(Math.floor(c.rng.next() * pool.length), 1)[0] as number;
    ignite(c, i, 0.6);
  }

  // drones on pads
  const kinds: DroneKind[] = [];
  (['SCOUT', 'COURIER', 'LIFTER'] as const).forEach((k) => {
    for (let i = 0; i < cfg.drones[k]; i++) kinds.push(k);
  });
  s.drones = kinds.map((k, i) => createDrone(i, k, city.pads[i] ?? city.base));
  updateNoFly(s);

  // R1.4 reachability: every victim must be reachable from base
  for (const v of s.victims) {
    let ok = victimReachable(s, v);
    for (let r = 0; r < MAX_REPLACE && !ok; r++) {
      replaceVictim(c, v);
      ok = victimReachable(s, v);
    }
    if (!ok) {
      if (attempt + 1 >= MAX_ATTEMPTS) throw new Error('City generation failed reachability check');
      return generate(seed, cfg, variant, attempt + 1);
    }
  }
  for (const sig of s.signals) refreshSignalAnchor(s, sig);
  closeCtx(c);
  return { state: s, events: c.events };
}

export function victimReachable(s: WorldState, v: Victim): boolean {
  const pseudo = { pos: v.pos, errorRadius: 0 } as SosSignal;
  const goal = goalFor(s, pseudo, 'EXTRACT');
  if (!goal) return false;
  const start = s.city.pads[0] ?? s.city.base;
  const out = planPath({ ...s.grid, start, goal, cruiseLayer: 22 });
  return out.path !== null;
}

function replaceVictim(c: ReturnType<typeof makeCtx>, v: Victim): void {
  const s = c.s;
  const fireFree = s.city.buildings.filter((b: Building) => (s.fire[b.sector] as number) === 0 && (s.buildingDamage[b.idx] as number) > 0);
  const b = c.rng.pick(fireFree.length ? fireFree : s.city.buildings);
  v.pos = pointOn(c, b);
  v.sector = sectorOf(s.city.size, v.pos);
}

function refreshSignalAnchor(s: WorldState, sig: SosSignal): void {
  if (sig.isGhost) return;
  const vs = s.victims.filter((v) => v.signalId === sig.id);
  const cen = centroid(vs);
  if (Math.hypot(cen.x - sig.pos.x, cen.z - sig.pos.z) > sig.errorRadius) sig.pos = { x: cen.x, y: 0, z: cen.z };
}
