/** Aftershocks + wind shifts (R2.2, R13.1). */
import type { Ctx } from '../ctx';
import { SectorKind, type Building } from '../types';
import { startCollapse } from './collapse';
import { ignite } from './fire';

export function stepAftershock(c: Ctx): void {
  const s = c.s;
  const cfg = s.config.aftershocks;
  if (s.aftershocksDone >= cfg.count || s.tick < s.nextAftershock) return;
  s.aftershocksDone++;
  s.nextAftershock = s.tick + c.rng.int(cfg.interval[0], cfg.interval[1]);
  const magnitude = Math.round(c.rng.range(0.5, 1) * 100) / 100;
  s.lastShake = { tick: s.tick, magnitude };
  s.hazards.push({ id: c.id('H'), kind: 'AFTERSHOCK', sector: -1, buildingIdx: -1, startsAt: s.tick, endsAt: s.tick + 30, magnitude });
  c.emit('WORLD', 'AFTERSHOCK', { magnitude: Math.round(magnitude * 60) / 10 + 2 });

  const pool: Building[] = s.city.buildings.filter(
    (b) => (s.buildingDamage[b.idx] as number) < 2 && b.height >= 15 && b.sector !== s.city.baseSector,
  );
  const n = Math.min(pool.length, c.rng.int(1, 3));
  for (let i = 0; i < n; i++) {
    const k = Math.floor(c.rng.next() * pool.length);
    const b = pool.splice(k, 1)[0];
    if (b) startCollapse(c, b, c.rng.int(50, 150));
  }
  // gas-line fire
  if (c.rng.chance(0.5)) {
    const blocks = s.city.sectorKinds.map((k, i) => (k === SectorKind.BLOCK ? i : -1)).filter((i) => i >= 0);
    if (blocks.length) ignite(c, c.rng.pick(blocks));
  }
}

export function stepWind(c: Ctx): void {
  const s = c.s;
  const w = s.config.wind;
  if (w.shifts <= 0 || s.windShiftsDone >= w.shifts || s.tick < s.nextWindShift) return;
  s.windShiftsDone++;
  const span = s.config.durationTicks > 0 ? s.config.durationTicks : 9000;
  s.nextWindShift = s.tick + Math.round(span / (w.shifts + 1));
  const turn = (c.rng.chance(0.5) ? 1 : -1) * c.rng.range(Math.PI / 3, (2 * Math.PI) / 3);
  let dir = s.wind.dir + turn;
  dir = ((dir % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  s.wind = { dir: Math.round(dir * 1000) / 1000, speed: Math.round(c.rng.range(w.speed[0], w.speed[1]) * 10) / 10 };
  c.emit('WORLD', 'WIND_SHIFT', { dir: Math.round((dir * 180) / Math.PI), speed: s.wind.speed });
}
