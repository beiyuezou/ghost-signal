/** Building collapse countdowns (R2.2, design 5.9). */
import type { Ctx } from '../ctx';
import type { Building, Damage } from '../types';
import { forFootprint, solidHeight } from '../world/cityGen';
import { LAYERS, VOXEL } from '../types';
import { spawnCollapseSignal } from '../signals/sosGenerator';

export function startCollapse(c: Ctx, b: Building, ticks: number): void {
  if (c.s.hazards.some((h) => h.kind === 'COLLAPSE' && h.buildingIdx === b.idx)) return;
  c.s.hazards.push({
    id: c.id('H'),
    kind: 'COLLAPSE',
    sector: b.sector,
    buildingIdx: b.idx,
    startsAt: c.s.tick,
    endsAt: c.s.tick + ticks,
    magnitude: 1,
  });
  c.emit('WORLD', 'COLLAPSE_WARNING', { buildingId: b.id, sector: b.sector, seconds: Math.round(ticks / 10) });
}

export function stepCollapse(c: Ctx): void {
  const s = c.s;
  const done = s.hazards.filter((h) => h.kind === 'COLLAPSE' && s.tick >= h.endsAt);
  if (done.length === 0) {
    s.hazards = s.hazards.filter((h) => h.kind !== 'AFTERSHOCK' || s.tick < h.endsAt);
    return;
  }
  const solid = new Uint8Array(s.grid.solid); // copy-on-write
  for (const h of done) {
    const b = s.city.buildings[h.buildingIdx];
    if (!b) continue;
    const dmg: Damage = 2;
    s.buildingDamage[b.idx] = dmg;
    const layers = Math.min(LAYERS - 4, Math.ceil(solidHeight(b, dmg) / VOXEL));
    forFootprint(b, s.grid.nx, (col) => {
      solid[col] = layers;
    });
    for (const v of s.victims) {
      if (v.pos.x >= b.x && v.pos.x <= b.x + b.w && v.pos.z >= b.z && v.pos.z <= b.z + b.d) {
        v.pos = { ...v.pos, y: layers * VOXEL };
      }
    }
    c.emit('WORLD', 'COLLAPSE', { buildingId: b.id, sector: b.sector });
    // people inside may now be trapped
    if (c.rng.chance(0.5)) {
      const plan = spawnCollapseSignal(c, b);
      // surface heights must reflect the new rubble
      for (const v of plan.victims) v.pos = { ...v.pos, y: layers * VOXEL };
      s.signals.push(plan.signal);
      s.victims.push(...plan.victims);
    }
  }
  s.grid = { ...s.grid, solid, solidVersion: s.grid.solidVersion + 1 };
  const ids = new Set(done.map((h) => h.id));
  s.hazards = s.hazards.filter((h) => !ids.has(h.id) && (h.kind !== 'AFTERSHOCK' || s.tick < h.endsAt));
}
