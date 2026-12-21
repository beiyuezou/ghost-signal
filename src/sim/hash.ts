/** Canonical state hash for determinism / replay checks (P1, P2). */
import type { WorldState } from './types';

function fnv1a(str: string, h = 0x811c9dc5): number {
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

export function canonicalState(s: WorldState): unknown {
  return {
    tick: s.tick,
    variant: s.variant,
    rng: s.rngState,
    seq: s.seq,
    id: s.idCounter,
    status: s.status,
    mode: s.mode,
    wind: s.wind,
    fire: s.fire.map(r4),
    fuel: s.fuel.map(r4),
    smoke: s.smoke.map(r4),
    dmg: s.buildingDamage,
    solidV: s.grid.solidVersion,
    noFly: s.grid.noFlyTop,
    hazards: s.hazards,
    signals: s.signals,
    victims: s.victims.map((v) => ({ ...v, vitality: r4(v.vitality) })),
    drones: s.drones.map((d) => ({ ...d, battery: r4(d.battery), distance: r4(d.distance) })),
    missions: s.missions,
    alerts: s.alerts,
    score: s.score,
    nav: s.pendingNav.map((r) => [r.id, r.droneId, r.applyAt, r.start, r.goal]),
    // parked units never change until someone drives; leaving them out keeps older replay hashes valid
    ...(s.pilot.used ? { units: s.units.map((u) => ({ ...u, speed: r4(u.speed), health: r4(u.health) })), pilot: s.pilot } : {}),
  };
}

export function hashState(s: WorldState): string {
  const str = JSON.stringify(canonicalState(s));
  const a = fnv1a(str);
  const b = fnv1a(str, 0x01234567);
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
