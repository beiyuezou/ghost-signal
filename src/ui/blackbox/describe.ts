import type { Lang } from '../../config/settings';
import { stateLabel } from '../../i18n';
import type { BlackBoxEvent, Command } from '../../sim/types';

const ZH: Record<string, string> = {
  SIGNAL_DETECTED: '雷达捕获信号', SIGNAL_CONFIRMED: '信号确认', SIGNAL_GHOST: '幽灵信号', SIGNAL_LOCATED: '信号定位', SIGNAL_RESOLVED: '信号解除', SIGNAL_EXPIRED: '信号失联',
  PRIORITY_SET: '优先级评估', PRIORITY_CHANGED: '优先级变化', PRIORITY_OVERRIDE: '人工覆盖优先级', PLAN_PROPOSED: '提出方案', MISSION_ACTIVE: '任务执行', MISSION_DONE: '任务完成',
  MISSION_CANCELLED: '任务取消', PATH_COMMITTED: '航线提交', PATH_FAILED: '航线失败', REPLAN: '重新规划', DECONFLICT_CLIMB: '避让爬升', FAULT: '故障', SUGGESTION: '处理建议',
  AUTO_APPLIED: '自动处置', DRONE_RECONNECTED: '链路恢复', FAULT_CLEARED: '故障解除', DRONE_LOST: '无人机坠毁', DRONE_HOME: '返回基地', LOW_BATTERY_RECALL: '低电量召回', HOLD_ABORT: '悬停中止',
  VICTIM_SUPPLIED: '投送补给', VICTIM_EXTRACTED: '救出', VICTIM_LOST: '被困者失联', GHOST_WASTE: '幽灵浪费', AFTERSHOCK: '余震', COLLAPSE_WARNING: '坍塌预警', COLLAPSE: '建筑坍塌',
  FIRE_IGNITE: '起火', FIRE_SPREAD: '火势蔓延', WIND_SHIFT: '风向变化', THERMAL_RESULT: '热成像扫描', COMMAND: '指令', COMMAND_REJECTED: '指令拒绝', LEVEL_END: '演练结束', DRONE_ON_TASK: '抵达目标',
  PILOT_TAKEN: '接管驾驶', PILOT_RELEASED: '交还 AI', PILOT_ACTION: '开始行动', PILOT_ACTION_CANCELLED: '行动中断', PILOT_VERIFIED: '现场核实', VICTIM_PICKED_UP: '接上伤员',
  PILOT_RESUPPLIED: '补充药品', UNIT_DOWN: '队员撤下休整', UNIT_RECOVERED: '队员归队',
};

function cmdText(c: Command, lang: Lang): string {
  switch (c.t) {
    case 'REASSIGN':
      return `${c.t} ${c.droneId} → ${c.missionId}`;
    case 'DISPATCH':
      return `${c.t} ${c.droneId} ${stateLabel(lang, c.type)} ${c.signalId}`;
    case 'SET_PRIORITY':
      return `${c.t} ${c.signalId}=${c.score}`;
    case 'THERMAL_SCAN':
      return `${c.t} (${Math.round(c.pos.x)}, ${Math.round(c.pos.z)})`;
    case 'SET_MODE':
      return `${c.t} ${c.mode}`;
    case 'ACCEPT_PLAN':
    case 'PILOT_RELEASE':
    case 'PILOT_ACT':
      return c.t;
    case 'PILOT_TAKE':
      return `${c.t} ${c.target.id}`;
    case 'PILOT_INPUT':
      return `${c.t} ${c.input.throttle}/${c.input.steer}/${c.input.lift}${c.input.boost ? ' boost' : ''}${c.input.brake ? ' stop' : ''}`;
    default:
      return `${c.t} ${'droneId' in c ? c.droneId : 'signalId' in c ? c.signalId : 'missionId' in c ? c.missionId : ''}`;
  }
}

export function describeEvent(e: BlackBoxEvent, lang: Lang): string {
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const name = lang === 'zh' ? (ZH[e.type] ?? e.type) : e.type.replace(/_/g, ' ');
  const bits: string[] = [];
  for (const k of ['signalId', 'droneId', 'missionId', 'buildingId', 'unitId', 'id', 'by']) if (typeof p[k] === 'string') bits.push(String(p[k]));
  if (typeof p.type === 'string') bits.push(stateLabel(lang, p.type));
  if (typeof p.kind === 'string') bits.push(stateLabel(lang, p.kind));
  if (typeof p.score === 'number') bits.push(`P${p.score}`);
  if (typeof p.vitality === 'number') bits.push(`♥${p.vitality}`);
  if (typeof p.magnitude === 'number') bits.push(`M${p.magnitude}`);
  if (Array.isArray(p.sectors)) bits.push(`+${p.sectors.length} sectors`);
  if (e.type === 'COMMAND' || e.type === 'COMMAND_REJECTED' || e.type === 'AUTO_APPLIED') bits.push(cmdText(p.command as Command, lang));
  if (e.type === 'THERMAL_RESULT') bits.push(`→ ${(p.revealed as string[]).join(', ') || '—'}`);
  if (e.type === 'LEVEL_END') bits.push(`${String(p.status)} ${String(p.rescued)}/${String(p.total)}`);
  return `${name} ${bits.join(' ')}`;
}
