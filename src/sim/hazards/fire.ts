/** Fire cellular automaton over sectors (R2.1). */
import type { Ctx } from '../ctx';

const GROW = 0.012;
const BURN = 0.0016;
const DECAY = 0.01;
export const FIRE_ACTIVE = 0.25;

const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Wind multiplier for spreading in direction (dx,dz). Wind dir = heading the wind blows toward. */
export function windFactor(dir: number, speed: number, dx: number, dz: number): number {
  const a = Math.atan2(dz, dx);
  return Math.max(0.15, 1 + (speed / 5) * Math.cos(a - dir));
}

export function stepFire(c: Ctx): void {
  const s = c.s;
  const n = s.city.size;
  const fire = s.fire;
  const fuel = s.fuel;
  const flam = s.city.flammability;
  const spread = s.config.fireSpread;
  const ignite: number[] = [];

  for (let i = 0; i < fire.length; i++) {
    const f = fire[i] as number;
    if (f <= 0) continue;
    const x = i % n;
    const z = (i - x) / n;
    if (f > 0.3) {
      for (const [dx, dz] of N4) {
        const xx = x + dx;
        const zz = z + dz;
        if (xx < 0 || zz < 0 || xx >= n || zz >= n) continue;
        const j = zz * n + xx;
        if ((fire[j] as number) > 0 || (fuel[j] as number) < 0.05 || (flam[j] as number) <= 0) continue;
        const p = spread * windFactor(s.wind.dir, s.wind.speed, dx, dz) * (flam[j] as number) * f;
        if (c.rng.next() < p) ignite.push(j);
      }
    }
  }

  for (let i = 0; i < fire.length; i++) {
    const f = fire[i] as number;
    if (f <= 0) continue;
    if ((fuel[i] as number) > 0) {
      fire[i] = Math.min(1, f + GROW);
      fuel[i] = Math.max(0, (fuel[i] as number) - BURN * f);
    } else {
      const nf = f - DECAY;
      fire[i] = nf > 0 ? nf : 0;
    }
  }

  for (const j of ignite) {
    if ((fire[j] as number) > 0) continue;
    fire[j] = 0.05;
    s.pendingIgnitions.push(j);
  }

  if (s.pendingIgnitions.length > 0 && s.tick - s.lastFireLog >= 50) {
    c.emit('WORLD', 'FIRE_SPREAD', { sectors: [...s.pendingIgnitions].sort((a, b) => a - b) });
    s.pendingIgnitions = [];
    s.lastFireLog = s.tick;
  }
}

/** Start a fire in a sector (initial fires, aftershock gas leaks). */
export function ignite(c: Ctx, sector: number, intensity = 0.4): boolean {
  if ((c.s.fuel[sector] as number) < 0.05 || (c.s.city.flammability[sector] as number) <= 0) return false;
  if ((c.s.fire[sector] as number) > 0) return false;
  c.s.fire[sector] = intensity;
  c.emit('WORLD', 'FIRE_IGNITE', { sector });
  return true;
}
