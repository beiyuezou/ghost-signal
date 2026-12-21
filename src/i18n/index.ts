import type { Lang } from '../config/settings';
import { en, zh, type StringKey } from './strings';

export type { StringKey };

const TABLES: Record<Lang, Record<StringKey, string>> = { zh, en };

export function translate(lang: Lang, key: StringKey): string {
  return TABLES[lang][key] ?? zh[key];
}

export const ACTION_LABEL: Record<Lang, Record<string, string>> = {
  zh: {
    pause: '暂停 / 继续', speed1: '1× 速度', speed2: '2× 速度', speed4: '4× 速度', nightVision: '夜视', thermal: '热成像',
    follow: '跟随选中无人机', acceptPlan: '确认 CREW 方案', toggleMode: '切换自动/手动', blackBox: '黑匣子', recall: '召回选中无人机',
    reconnect: '重连选中无人机', markGhost: '标记疑似幽灵', cancelMission: '取消选中任务', nextDrone: '下一架无人机', nextSignal: '下一条信号',
    priorityUp: '提高优先级', priorityDown: '降低优先级', unlockPriority: '解锁优先级', centerBase: '镜头回到基地', cycleTime: '切换时间（自动/黎明/白天/黄昏/夜晚）', cycleSeason: '切换季节（春/夏/秋/冬）', pilot: '驾驶 / 交还 AI', abort: '中止（暂停，可继续）', help: '快捷键帮助', menu: '暂停菜单',
  },
  en: {
    pause: 'Pause / resume', speed1: 'Speed 1×', speed2: 'Speed 2×', speed4: 'Speed 4×', nightVision: 'Night vision', thermal: 'Thermal',
    follow: 'Follow selected drone', acceptPlan: 'Accept CREW plan', toggleMode: 'Toggle auto/manual', blackBox: 'Black box', recall: 'Recall selected drone',
    reconnect: 'Reconnect selected drone', markGhost: 'Mark suspected ghost', cancelMission: 'Cancel selected mission', nextDrone: 'Next drone', nextSignal: 'Next signal',
    priorityUp: 'Raise priority', priorityDown: 'Lower priority', unlockPriority: 'Unlock priority', centerBase: 'Camera to base', cycleTime: 'Cycle time of day', cycleSeason: 'Cycle season', pilot: 'Drive / hand back to AI', abort: 'Abort (pause, resumable)', help: 'Shortcut help', menu: 'Pause menu',
  },
};

export const STATE_LABEL: Record<Lang, Record<string, string>> = {
  zh: {
    DETECTED: '未核实', CONFIRMED: '已确认', GHOST: '幽灵', RESOLVED: '已救出', EXPIRED: '已失联', HIDDEN: '隐藏',
    IDLE: '待命', EN_ROUTE: '飞行中', ON_TASK: '执行中', RETURNING: '返航', CHARGING: '充电', FAULT: '故障', LOST: '坠毁', MANUAL: '手动驾驶',
    VERIFY: '核实', SEARCH: '搜索', DELIVER: '投送', EXTRACT: '吊运', RETURN: '返航',
    SCOUT: '侦察', COURIER: '投送', LIFTER: '吊运',
    DISCONNECT: '数据链中断', GPS_DRIFT: 'GPS 漂移', BATTERY_DROP: '电池骤降', COMMS_LAG: '通讯延迟', LOW_BATTERY: '电量不足', PATH_BLOCKED: '航线受阻',
    PROPOSED: '待确认', ACTIVE: '执行中', DONE: '完成', FAILED: '失败', CANCELLED: '取消',
  },
  en: {
    DETECTED: 'Unverified', CONFIRMED: 'Confirmed', GHOST: 'Ghost', RESOLVED: 'Rescued', EXPIRED: 'Lost', HIDDEN: 'Hidden',
    IDLE: 'Idle', EN_ROUTE: 'En route', ON_TASK: 'On task', RETURNING: 'Returning', CHARGING: 'Charging', FAULT: 'Fault', LOST: 'Crashed', MANUAL: 'Piloted',
    VERIFY: 'Verify', SEARCH: 'Search', DELIVER: 'Deliver', EXTRACT: 'Extract', RETURN: 'Return',
    SCOUT: 'Scout', COURIER: 'Courier', LIFTER: 'Lifter',
    DISCONNECT: 'Datalink lost', GPS_DRIFT: 'GPS drift', BATTERY_DROP: 'Battery drop', COMMS_LAG: 'Comms lag', LOW_BATTERY: 'Low battery', PATH_BLOCKED: 'Route blocked',
    PROPOSED: 'Pending', ACTIVE: 'Active', DONE: 'Done', FAILED: 'Failed', CANCELLED: 'Cancelled',
  },
};

export function stateLabel(lang: Lang, k: string): string {
  return STATE_LABEL[lang][k] ?? k;
}
