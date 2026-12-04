/** Random drone faults (R11.1). */
import type { Ctx } from '../ctx';
import { requestPath } from '../crew/navigatorClient';
import type { Drone, FaultKind } from '../types';
import { AIRBORNE } from './drone';
import { crash } from './motion';

const WEIGHTS: [FaultKind, number][] = [
  ['DISCONNECT', 0.3],
  ['GPS_DRIFT', 0.3],
  ['BATTERY_DROP', 0.2],
  ['COMMS_LAG', 0.2],
];

export const DISCONNECT_DEADLINE = 600; // 60 s until the drone is lost
export const RECONNECT_TICKS = 20;

function pickKind(r: number): FaultKind {
  let acc = 0;
  for (const [k, w] of WEIGHTS) {
    acc += w;
    if (r < acc) return k;
  }
  return 'COMMS_LAG';
}

export function stepFaults(c: Ctx): void {
  const s = c.s;
  const scale = s.config.endless ? 1 + s.tick / 15000 : 1;
  const p = (s.config.faultRatePerMin / 600) * scale;
  for (const d of s.drones) {
    if (d.state === 'LOST') continue;
    if (d.fault) {
      progress(c, d);
      continue;
    }
    if (!AIRBORNE.has(d.state) || p <= 0) continue;
    if (c.rng.next() >= p) continue;
    inject(c, d, pickKind(c.rng.next()));
  }
}

export function inject(c: Ctx, d: Drone, kind: FaultKind): void {
  const s = c.s;
  switch (kind) {
    case 'DISCONNECT':
      d.resumeState = d.state;
      d.state = 'FAULT';
      d.fault = { kind, since: s.tick, until: s.tick + DISCONNECT_DEADLINE };
      c.emit('WORLD', 'FAULT', { droneId: d.id, kind }, [{ k: 'faultDisconnect' }]);
      break;
    case 'GPS_DRIFT':
      d.fault = { kind, since: s.tick, until: s.tick + 200 };
      c.emit('WORLD', 'FAULT', { droneId: d.id, kind }, [{ k: 'faultGps' }]);
      break;
    case 'BATTERY_DROP': {
      const drop = c.rng.int(10, 20);
      d.battery = Math.max(0.5, d.battery - drop);
      d.fault = { kind, since: s.tick, until: s.tick + 30 };
      c.emit('WORLD', 'FAULT', { droneId: d.id, kind, drop }, [{ k: 'faultBattery', v: drop }]);
      break;
    }
    case 'COMMS_LAG':
      d.fault = { kind, since: s.tick, until: s.tick + 120 };
      c.emit('WORLD', 'FAULT', { droneId: d.id, kind }, [{ k: 'faultLag' }]);
      break;
  }
}

function progress(c: Ctx, d: Drone): void {
  const s = c.s;
  const f = d.fault;
  if (!f) return;
  if (f.reconnectingUntil !== undefined && s.tick >= f.reconnectingUntil) {
    clearFault(c, d, 'DRONE_RECONNECTED');
    return;
  }
  if (s.tick >= f.until) {
    if (f.kind === 'DISCONNECT') crash(c, d, 'SIGNAL_LOST');
    else clearFault(c, d, 'FAULT_CLEARED');
  }
}

function clearFault(c: Ctx, d: Drone, type: string): void {
  const kind = d.fault?.kind;
  d.fault = undefined;
  if (d.state === 'FAULT') {
    d.state = d.resumeState ?? 'RETURNING';
    d.resumeState = undefined;
    if ((d.state === 'EN_ROUTE' || d.state === 'RETURNING') && !d.path && !d.navReqId) {
      requestPath(c, d, d.navGoal ?? d.home);
    }
  }
  c.emit('WORLD', type, { droneId: d.id, kind });
}

export function canReconnect(d: Drone): boolean {
  return !!d.fault && (d.fault.kind === 'DISCONNECT' || d.fault.kind === 'GPS_DRIFT') && d.fault.reconnectingUntil === undefined;
}
