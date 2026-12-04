/** CREW · Watchdog: anomaly detection + suggestions within 1 tick (R11.3). */
import type { Ctx } from '../ctx';
import { escapeClimb, returnNeed } from '../drones/battery';
import { goHome } from '../drones/motion';
import { canReconnect } from '../drones/faults';
import type { Alert, Command, Drone, ReasonCode } from '../types';
import { applyCommand, validateCommand } from '../commands';

export const AUTO_ALERT_DELAY = 40;
export const HOLD_ABORT_TICKS = 60;

export function stepWatchdog(c: Ctx): void {
  const s = c.s;
  for (const d of s.drones) {
    if (d.state === 'LOST') continue;
    // battery safety: active mission but not enough to get home
    const m = d.missionId ? s.missions.find((x) => x.id === d.missionId) : undefined;
    if (m && m.status === 'ACTIVE' && (d.state === 'EN_ROUTE' || d.state === 'ON_TASK')) {
      if (d.battery < returnNeed(d, s.grid) * 1.15 + 1) {
        m.status = 'FAILED';
        m.endedAt = s.tick;
        goHome(c, d);
        c.emit('WATCHDOG', 'LOW_BATTERY_RECALL', { droneId: d.id, missionId: m.id, battery: Math.round(d.battery) }, [{ k: 'lowBattery', v: Math.round(d.battery) }]);
      }
    }
    // a drone holding on an unreachable goal must not wait forever, and never inside a hazard
    if (m && m.status === 'ACTIVE' && d.state === 'EN_ROUTE' && d.holding && d.holdSince >= 0) {
      const inHazard = escapeClimb(d, s.grid) > 0;
      if (inHazard || s.tick - d.holdSince >= HOLD_ABORT_TICKS) {
        m.status = 'FAILED';
        m.endedAt = s.tick;
        goHome(c, d);
        c.emit('WATCHDOG', 'HOLD_ABORT', { droneId: d.id, missionId: m.id, inHazard }, [{ k: inHazard ? 'holdHazard' : 'holdTimeout' }]);
      }
    }
    if (d.fault && !s.alerts.some((a) => a.droneId === d.id && a.fault === d.fault?.kind && a.createdAt >= d.fault.since)) {
      raise(c, d);
    }
  }

  for (const a of s.alerts) {
    if (a.resolved) continue;
    const d = s.drones.find((x) => x.id === a.droneId);
    if (!d || d.state === 'LOST') {
      a.resolved = true;
      continue;
    }
    if (a.fault === 'PATH_BLOCKED') {
      if (!d.holding) a.resolved = true;
    } else if (a.fault !== 'LOW_BATTERY' && (!d.fault || d.fault.kind !== a.fault || d.fault.reconnectingUntil !== undefined)) {
      a.resolved = true;
    }
    if (!a.resolved && a.autoAt >= 0 && s.tick >= a.autoAt && a.suggestion) {
      const cmd = a.suggestion;
      if (validateCommand(s, cmd) === null) {
        applyCommand(c, cmd, 'WATCHDOG');
        c.emit('WATCHDOG', 'AUTO_APPLIED', { alertId: a.id, command: cmd }, [{ k: 'autoApplied' }]);
      }
      a.resolved = true;
    }
  }
  // keep the alert list bounded
  if (s.alerts.length > 60) s.alerts = s.alerts.filter((a) => !a.resolved || s.tick - a.createdAt < 300);
}

function raise(c: Ctx, d: Drone): void {
  const s = c.s;
  const f = d.fault;
  if (!f) return;
  let suggestion: Command | null = null;
  const reasons: ReasonCode[] = [];
  if (f.kind === 'DISCONNECT' || f.kind === 'GPS_DRIFT') {
    if (canReconnect(d)) suggestion = { t: 'RECONNECT', droneId: d.id };
    reasons.push({ k: f.kind === 'DISCONNECT' ? 'faultDisconnect' : 'faultGps' });
  } else if (f.kind === 'BATTERY_DROP') {
    reasons.push({ k: 'faultBattery', v: Math.round(d.battery) });
    if (d.missionId && d.battery < returnNeed(d, s.grid) * 1.6) suggestion = { t: 'RECALL', droneId: d.id };
  } else {
    reasons.push({ k: 'faultLag' });
  }
  const alert: Alert = {
    id: c.id('A'),
    droneId: d.id,
    fault: f.kind,
    createdAt: s.tick,
    autoAt: s.mode === 'AUTO' ? s.tick + AUTO_ALERT_DELAY : -1,
    suggestion,
    resolved: false,
  };
  s.alerts.push(alert);
  c.emit('WATCHDOG', 'SUGGESTION', { alertId: alert.id, droneId: d.id, fault: f.kind, suggestion }, reasons);
}
