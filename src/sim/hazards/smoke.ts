/** Smoke advection-diffusion over sectors (R2.3). Deterministic, no RNG. */
import type { WorldState } from '../types';

export function stepSmoke(s: WorldState): void {
  const n = s.city.size;
  const old = s.smoke;
  const next = new Array<number>(old.length);
  // upwind neighbour: smoke arrives from the opposite of the wind heading
  const ux = -Math.cos(s.wind.dir);
  const uz = -Math.sin(s.wind.dir);
  const ax = Math.abs(ux) >= Math.abs(uz);
  const sx = ax ? Math.sign(ux) : 0;
  const sz = ax ? 0 : Math.sign(uz);
  const adv = Math.min(0.08, 0.012 * s.wind.speed);
  for (let i = 0; i < old.length; i++) {
    const x = i % n;
    const z = (i - x) / n;
    const xx = x + sx;
    const zz = z + sz;
    const up = xx >= 0 && zz >= 0 && xx < n && zz < n ? (old[zz * n + xx] as number) : 0;
    const cur = old[i] as number;
    const v = cur * (0.985 - adv) + up * adv + (s.fire[i] as number) * 0.02;
    next[i] = v < 0.002 ? 0 : Math.min(1, v);
  }
  s.smoke = next;
}
