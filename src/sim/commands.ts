/** Player (and auto-applied Watchdog) commands: validation + application (R4.3, R5.5, R8). */
import type { Ctx } from './ctx';
import { activateProposal, checkFeasible, pairKey, startMission, type TaskType } from './crew/dispatcher';
import { availableDrones } from './crew/triage';
import { canReconnect, RECONNECT_TICKS } from './drones/faults';
import { goHome, releaseDrone } from './drones/motion';
import { THERMAL_COOLDOWN_TICKS, thermalScan } from './signals/ghost';
import type { Command, EventSource, Mission, WorldState } from './types';
import { AUTO_ALERT_DELAY } from './crew/watchdog';
import { releaseControl, setInput, startAction, takeControl, validatePilot } from './pilot/pilot';

const VETO_TICKS = 150;

/** Returns null when valid, otherwise a human-readable rejection reason (zh). */
export function validateCommand(s: WorldState, cmd: Command): string | null {
  if (s.status !== 'running') return '演练已结束';
  const drone = (id: string) => s.drones.find((d) => d.id === id);
  const mission = (id: string) => s.missions.find((m) => m.id === id);
  const signal = (id: string) => s.signals.find((x) => x.id === id);
  switch (cmd.t) {
    case 'ACCEPT_PLAN':
      return s.missions.some((m) => m.status === 'PROPOSED') ? null : '没有待确认方案';
    case 'REASSIGN': {
      const d = drone(cmd.droneId);
      const m = mission(cmd.missionId);
      if (!d) return '无人机不存在';
      if (!m || (m.status !== 'PROPOSED' && m.status !== 'ACTIVE') || m.type === 'RETURN') return '任务不可改派';
      if (m.droneId === d.id) return '已由该无人机执行';
      const busy = d.missionId && d.missionId !== m.id;
      if (busy || !availableDrones(s).some((x) => x.id === d.id)) return '无人机正在执行其他任务';
      const f = checkFeasible(s, d, signal(m.targetSignalId ?? ''), m.type as TaskType, m.type === 'EXTRACT' ? d.payload : 1);
      return f.ok ? null : (f.reason ?? '不可行');
    }
    case 'DISPATCH': {
      const d = drone(cmd.droneId);
      if (!d) return '无人机不存在';
      if (cmd.type === 'RETURN') return '请使用召回';
      if (!availableDrones(s).some((x) => x.id === d.id)) return '无人机正在执行其他任务';
      const f = checkFeasible(s, d, signal(cmd.signalId), cmd.type, cmd.type === 'EXTRACT' ? d.payload : 1);
      return f.ok ? null : (f.reason ?? '不可行');
    }
    case 'SET_PRIORITY': {
      const sig = signal(cmd.signalId);
      if (!sig || (sig.state !== 'DETECTED' && sig.state !== 'CONFIRMED')) return '信号不可调整';
      return cmd.score >= 0 && cmd.score <= 100 && Number.isFinite(cmd.score) ? null : '优先级须在 0–100';
    }
    case 'UNLOCK_PRIORITY': {
      const sig = signal(cmd.signalId);
      return sig?.priority?.lockedByPlayer ? null : '优先级未锁定';
    }
    case 'RECALL': {
      const d = drone(cmd.droneId);
      if (!d || d.state === 'LOST') return '无人机不可用';
      if (d.state === 'IDLE' || d.state === 'CHARGING') return '无人机已在基地';
      if (d.state === 'FAULT') return '数据链中断，需先重连';
      if (d.state === 'MANUAL') return '正在手动驾驶（按 P 交还 AI）';
      if (d.fault?.kind === 'COMMS_LAG') return '通讯延迟，指令无法送达';
      return null;
    }
    case 'CANCEL_MISSION': {
      const m = mission(cmd.missionId);
      return m && (m.status === 'PROPOSED' || m.status === 'ACTIVE') ? null : '任务不可取消';
    }
    case 'MARK_GHOST': {
      const sig = signal(cmd.signalId);
      return sig && sig.state === 'DETECTED' ? null : '只能标记未核实信号';
    }
    case 'THERMAL_SCAN':
      return s.tick - s.lastThermalTick >= THERMAL_COOLDOWN_TICKS ? null : '热成像扫描冷却中';
    case 'RECONNECT': {
      const d = drone(cmd.droneId);
      return d && canReconnect(d) ? null : '无需重连';
    }
    case 'SET_MODE':
      return cmd.mode === s.mode ? '已处于该模式' : null;
    case 'PILOT_TAKE':
    case 'PILOT_RELEASE':
    case 'PILOT_INPUT':
    case 'PILOT_ACT':
      return validatePilot(s, cmd);
    default:
      return '未知指令';
  }
}

export function applyCommand(c: Ctx, cmd: Command, source: EventSource = 'PLAYER'): void {
  const s = c.s;
  const err = validateCommand(s, cmd);
  if (err) {
    c.emit(source, 'COMMAND_REJECTED', { command: cmd }, [{ k: 'rejected', v: err }]);
    return;
  }
  c.emit(source, 'COMMAND', { command: cmd }, source === 'PLAYER' ? [{ k: 'playerOverride' }] : undefined);
  switch (cmd.t) {
    case 'ACCEPT_PLAN':
      for (const m of s.missions.filter((x) => x.status === 'PROPOSED')) activateProposal(c, m, 'PLAYER');
      break;
    case 'REASSIGN': {
      const m = s.missions.find((x) => x.id === cmd.missionId) as Mission;
      const d = s.drones.find((x) => x.id === cmd.droneId);
      if (!d) break;
      // drop any other proposal held by the new drone
      s.missions = s.missions.filter((x) => !(x.status === 'PROPOSED' && x.droneId === d.id && x.id !== m.id));
      if (m.status === 'ACTIVE' && m.droneId) {
        const prev = s.drones.find((x) => x.id === m.droneId);
        if (prev && prev.missionId === m.id) releaseDrone(c, prev);
      }
      const f = checkFeasible(s, d, s.signals.find((x) => x.id === m.targetSignalId), m.type as TaskType, m.type === 'EXTRACT' ? d.payload : 1);
      m.createdBy = 'PLAYER';
      if (f.ok) startMission(c, m, d, f, 'PLAYER');
      break;
    }
    case 'DISPATCH': {
      const d = s.drones.find((x) => x.id === cmd.droneId);
      const sig = s.signals.find((x) => x.id === cmd.signalId);
      if (!d || !sig || cmd.type === 'RETURN') break;
      s.missions = s.missions.filter((x) => !(x.status === 'PROPOSED' && x.droneId === d.id));
      const f = checkFeasible(s, d, sig, cmd.type, cmd.type === 'EXTRACT' ? d.payload : 1);
      const m: Mission = { id: c.id('M'), type: cmd.type, targetSignalId: sig.id, droneId: d.id, createdBy: 'PLAYER', status: 'PROPOSED', proposedAt: s.tick, benefit: 0, reasons: [{ k: 'playerOverride' }] };
      s.missions.push(m);
      if (f.ok) startMission(c, m, d, f, 'PLAYER');
      break;
    }
    case 'SET_PRIORITY': {
      const sig = s.signals.find((x) => x.id === cmd.signalId);
      if (!sig) break;
      const score = Math.round(cmd.score);
      sig.priority = { score, reasons: [...(sig.priority?.reasons ?? []), { k: 'locked' }], lockedByPlayer: true, logged: score };
      c.emit('PLAYER', 'PRIORITY_OVERRIDE', { signalId: sig.id, score }, [{ k: 'playerOverride' }]);
      break;
    }
    case 'UNLOCK_PRIORITY': {
      const sig = s.signals.find((x) => x.id === cmd.signalId);
      if (sig?.priority) sig.priority = { ...sig.priority, lockedByPlayer: false };
      break;
    }
    case 'RECALL': {
      const d = s.drones.find((x) => x.id === cmd.droneId);
      if (!d) break;
      const m = d.missionId ? s.missions.find((x) => x.id === d.missionId) : undefined;
      if (m && m.status === 'ACTIVE') {
        m.status = 'CANCELLED';
        m.endedAt = s.tick;
      }
      goHome(c, d);
      break;
    }
    case 'CANCEL_MISSION': {
      const m = s.missions.find((x) => x.id === cmd.missionId) as Mission;
      if (m.droneId && m.targetSignalId) s.vetoes.push({ key: pairKey(m.droneId, m.targetSignalId, m.type), until: s.tick + VETO_TICKS });
      if (m.status === 'PROPOSED') {
        s.missions = s.missions.filter((x) => x.id !== m.id);
      } else {
        m.status = 'CANCELLED';
        m.endedAt = s.tick;
        const d = s.drones.find((x) => x.id === m.droneId);
        if (d && d.missionId === m.id) releaseDrone(c, d);
      }
      break;
    }
    case 'MARK_GHOST': {
      const sig = s.signals.find((x) => x.id === cmd.signalId);
      if (sig) sig.suspectedGhost = !sig.suspectedGhost;
      break;
    }
    case 'THERMAL_SCAN': {
      s.lastThermalTick = s.tick;
      const found = thermalScan(c, cmd.pos);
      c.emit('PLAYER', 'THERMAL_RESULT', { pos: cmd.pos, revealed: found });
      break;
    }
    case 'RECONNECT': {
      const d = s.drones.find((x) => x.id === cmd.droneId);
      if (d?.fault) d.fault = { ...d.fault, reconnectingUntil: s.tick + RECONNECT_TICKS };
      break;
    }
    case 'SET_MODE':
      s.mode = cmd.mode;
      for (const a of s.alerts) if (!a.resolved) a.autoAt = cmd.mode === 'AUTO' ? s.tick + AUTO_ALERT_DELAY : -1;
      break;
    case 'PILOT_TAKE':
      takeControl(c, cmd.target);
      break;
    case 'PILOT_RELEASE':
      releaseControl(c, 'PLAYER');
      break;
    case 'PILOT_INPUT':
      setInput(c, cmd.input);
      break;
    case 'PILOT_ACT':
      startAction(c);
      break;
  }
}
