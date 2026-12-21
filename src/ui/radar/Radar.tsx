/**
 * CRT radar (R9): 4 s sweep, phosphor persistence, scanline texture and barrel distortion.
 * Signals are only (re)drawn when the sweep passes them, so stale contacts fade out.
 */
import { useEffect, useRef } from 'react';
import { SECTOR_SIZE } from '../../sim/types';
import { bearing, SWEEP_TICKS } from '../../sim/signals/radar';
import { getRenderer } from '../../game/session';
import { useStore, useT } from '../../state/store';
import { createCrtGl, type CrtGl } from './crtGl';
import { RADAR } from '../theme';

const SIZE = 320;
const TAU = Math.PI * 2;

export function Radar() {
  const t = useT();
  const glRef = useRef<HTMLCanvasElement>(null);
  const radiusRef = useRef(1);

  useEffect(() => {
    const out = glRef.current;
    if (!out) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const S = Math.round(SIZE * dpr);
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      return c;
    };
    const persist = mk();
    const comp = mk();
    const pctx = persist.getContext('2d') as CanvasRenderingContext2D;
    const cctx = comp.getContext('2d') as CanvasRenderingContext2D;
    out.width = out.height = S;
    let crt: CrtGl | null = createCrtGl(out);
    let ctx2d: CanvasRenderingContext2D | null = null;
    if (!crt) ctx2d = out.getContext('2d');
    let raf = 0;
    let lastTick = -1;
    let tickAt = performance.now();
    let prevAngle = 0;
    const cx = S / 2;
    const R = S / 2 - 6 * dpr;

    const draw = (now: number) => {
      const st = useStore.getState();
      const snap = st.snap;
      const pal = RADAR[st.settings.theme];
      const plain = st.settings.theme === 'seoul';
      if (snap) {
        if (snap.tick !== lastTick) {
          lastTick = snap.tick;
          tickAt = now;
        }
        const live = st.viewTick === null && !st.paused && snap.status === 'running';
        const frac = live ? Math.min(1, ((now - tickAt) / 100) * st.speed) : 0;
        const angle = (((snap.tick % SWEEP_TICKS) + frac) / SWEEP_TICKS) * TAU;
        const base = snap.city.base;
        const W = snap.city.size * SECTOR_SIZE;
        const maxR = Math.max(Math.hypot(base.x, base.z), Math.hypot(W - base.x, base.z), Math.hypot(base.x, W - base.z), Math.hypot(W - base.x, W - base.z));
        radiusRef.current = maxR;
        const k = R / maxR;
        const toPx = (x: number, z: number): [number, number] => [cx + (x - base.x) * k, cx + (z - base.z) * k];

        // phosphor decay
        // (destination-out fades blips to transparent, so the layer works over a light disc too)
        pctx.globalCompositeOperation = 'destination-out';
        pctx.fillStyle = `rgba(0, 0, 0, ${st.settings.reduceFlashing ? 0.025 : 0.035})`;
        pctx.fillRect(0, 0, S, S);
        pctx.globalCompositeOperation = 'source-over';
        // contacts swept between prevAngle and angle get a fresh blip
        const swept = (b: number) => {
          const a0 = prevAngle;
          let a1 = angle;
          if (a1 < a0) a1 += TAU;
          let bb = b;
          if (bb < a0) bb += TAU;
          return bb >= a0 && bb <= a1;
        };
        for (const s of snap.signals) {
          if (s.firstSeen < 0) continue;
          const b = bearing(base, s.pos);
          if (!swept(b)) continue;
          const [x, y] = toPx(s.pos.x, s.pos.z);
          const col = s.state === 'CONFIRMED' ? pal.confirmed : s.state === 'GHOST' ? pal.ghost : s.state === 'DETECTED' ? (s.suspectedGhost ? pal.ghost : pal.detected) : pal.stale;
          pctx.shadowBlur = pal.glow * dpr;
          pctx.shadowColor = col;
          pctx.fillStyle = col;
          pctx.strokeStyle = col;
          pctx.lineWidth = 1.5 * dpr;
          const r = 4.5 * dpr;
          if (s.state === 'DETECTED') {
            pctx.beginPath();
            pctx.moveTo(x, y - r);
            pctx.lineTo(x + r, y);
            pctx.lineTo(x, y + r);
            pctx.lineTo(x - r, y);
            pctx.closePath();
            if (s.suspectedGhost) pctx.stroke();
            else pctx.fill();
          } else if (s.state === 'CONFIRMED') {
            pctx.fillRect(x - r, y - 1.5 * dpr, 2 * r, 3 * dpr);
            pctx.fillRect(x - 1.5 * dpr, y - r, 3 * dpr, 2 * r);
          } else {
            pctx.beginPath();
            pctx.arc(x, y, r * 0.8, 0, TAU);
            pctx.stroke();
          }
          pctx.beginPath();
          pctx.arc(x, y, Math.max(2, s.errorRadius * k), 0, TAU);
          pctx.globalAlpha = 0.35;
          pctx.stroke();
          pctx.globalAlpha = 1;
          pctx.shadowBlur = 0;
        }
        // fires flare on the sweep too
        const n = snap.city.size;
        for (let i = 0; i < snap.fire.length; i++) {
          const f = snap.fire[i] as number;
          if (f < 0.25) continue;
          const x = (i % n) * SECTOR_SIZE + 5;
          const z = Math.floor(i / n) * SECTOR_SIZE + 5;
          if (!swept(bearing(base, { x, y: 0, z }))) continue;
          const [px, py] = toPx(x, z);
          pctx.fillStyle = `rgba(${pal.fire}, ${0.25 + f * 0.35})`;
          pctx.fillRect(px - 3 * dpr, py - 3 * dpr, 6 * dpr, 6 * dpr);
        }
        prevAngle = angle;

        // compose
        cctx.globalCompositeOperation = 'source-over';
        cctx.fillStyle = pal.bg;
        cctx.fillRect(0, 0, S, S);
        cctx.strokeStyle = pal.ring;
        cctx.lineWidth = 1 * dpr;
        for (let i = 1; i <= 4; i++) {
          cctx.beginPath();
          cctx.arc(cx, cx, (R * i) / 4, 0, TAU);
          cctx.stroke();
        }
        cctx.beginPath();
        cctx.moveTo(cx - R, cx);
        cctx.lineTo(cx + R, cx);
        cctx.moveTo(cx, cx - R);
        cctx.lineTo(cx, cx + R);
        cctx.stroke();
        // city outline
        const [x0, y0] = toPx(0, 0);
        cctx.strokeStyle = pal.outline;
        cctx.strokeRect(x0, y0, W * k, W * k);
        cctx.drawImage(persist, 0, 0);
        // sweep wedge
        const grd = cctx.createConicGradient ? cctx.createConicGradient(angle - 0.9, cx, cx) : null;
        if (grd) {
          grd.addColorStop(0, `rgba(${pal.sweep},0)`);
          grd.addColorStop(0.143, `rgba(${pal.sweep},${plain ? 0.18 : 0.28})`);
          grd.addColorStop(0.1432, `rgba(${pal.sweep},0)`);
          cctx.fillStyle = grd;
          cctx.beginPath();
          cctx.arc(cx, cx, R, 0, TAU);
          cctx.fill();
        }
        cctx.strokeStyle = pal.beam;
        cctx.lineWidth = 2 * dpr;
        cctx.beginPath();
        cctx.moveTo(cx, cx);
        cctx.lineTo(cx + Math.cos(angle) * R, cx + Math.sin(angle) * R);
        cctx.stroke();
        // drones (live transponders)
        for (const d of snap.drones) {
          if (d.state === 'LOST') continue;
          const [x, y] = toPx(d.pos.x, d.pos.z);
          cctx.fillStyle = d.fault ? pal.fault : pal.drone;
          cctx.fillRect(x - 1.5 * dpr, y - 1.5 * dpr, 3 * dpr, 3 * dpr);
        }
        cctx.fillStyle = pal.base;
        cctx.beginPath();
        cctx.arc(cx, cx, 3 * dpr, 0, TAU);
        cctx.fill();
        // bezel mask
        cctx.globalCompositeOperation = 'destination-in';
        cctx.beginPath();
        cctx.arc(cx, cx, R + 4 * dpr, 0, TAU);
        cctx.fill();
        cctx.globalCompositeOperation = 'source-over';
        if (crt) crt.render(comp, now / 1000, st.settings.reduceFlashing, plain);
        else ctx2d?.drawImage(comp, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      crt?.dispose();
      crt = null;
    };
  }, []);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const st = useStore.getState();
    const snap = st.snap;
    if (!snap) return;
    const r = e.currentTarget.getBoundingClientRect();
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    const ny = ((e.clientY - r.top) / r.height) * 2 - 1;
    const Rw = radiusRef.current * ((r.width / 2) / (r.width / 2 - 6));
    const wx = snap.city.base.x + nx * Rw;
    const wz = snap.city.base.z + ny * Rw;
    let best: { id: string; d: number; x: number; z: number } | null = null;
    for (const s of snap.signals) {
      if (s.firstSeen < 0) continue;
      const d = Math.hypot(s.pos.x - wx, s.pos.z - wz);
      if (d < Math.max(18, s.errorRadius) && (!best || d < best.d)) best = { id: s.id, d, x: s.pos.x, z: s.pos.z };
    }
    if (best) {
      st.set({ selected: { kind: 'signal', id: best.id }, radarClicked: true, following: null });
      getRenderer()?.focus({ x: best.x, z: best.z });
    } else {
      st.set({ following: null });
      getRenderer()?.focus({ x: wx, z: wz });
    }
  };

  return (
    <div className="panel radar" data-testid="radar">
      <canvas ref={glRef} onClick={onClick} aria-label={t('radar')} data-testid="radar-canvas" />
      <span className="rlabel"><span className="code">§00</span> {t('radar')}</span>
      <span className="rinfo">4s/REV</span>
    </div>
  );
}
