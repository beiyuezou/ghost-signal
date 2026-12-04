import type { ReasonCode } from './types';

export type Lang = 'zh' | 'en';

const KIND_ZH: Record<string, string> = { SCOUT: '侦察', COURIER: '投送', LIFTER: '吊运' };
const TYPE_ZH: Record<string, string> = { VERIFY: '核实', SEARCH: '搜索', DELIVER: '投送补给', EXTRACT: '吊运救出', RETURN: '返航' };

const ZH: Record<string, (v: ReasonCode['v']) => string> = {
  people: (v) => `${String(v)} 人`,
  vitalityLow: (v) => `生命值低 ${String(v)}`,
  vitality: (v) => `生命值 ${String(v)}`,
  fireNear: (v) => `火线 ${String(v)}m 内`,
  credibility: (v) => `可信度 ${String(v)}%`,
  far: (v) => `航程远 ${String(v)}m`,
  ghostSuspect: () => '疑似幽灵',
  locked: () => '人工锁定',
  unlocated: (v) => `位置误差 ±${String(v)}m`,
  smoke: (v) => `烟雾 ${String(v)}%`,
  assign: (v) => `指派 ${String(v)}`,
  task: (v) => TYPE_ZH[String(v)] ?? String(v),
  eta: (v) => `预计 ${String(v)}s 抵达`,
  battery: (v) => `电量余量 ${String(v)}%`,
  lowCred: () => '可信度不足，先核实',
  needLocate: () => '位置不明，先搜索',
  supply: (v) => `${String(v)} 人待补给`,
  extract: (v) => `${String(v)} 人待吊运`,
  hold: () => '航线受阻，悬停待命',
  holdHazard: () => '悬停于禁飞区内，中止任务撤离',
  holdTimeout: () => '目标持续不可达，中止任务返航',
  replan: () => '航线穿越禁飞区，重新规划',
  lowBattery: (v) => `电量 ${String(v)}% 不足以完成任务，强制返航`,
  faultDisconnect: () => '数据链中断，建议重连',
  faultGps: () => 'GPS 漂移，建议重新校准',
  faultBattery: (v) => `电池骤降 ${String(v)}%`,
  faultLag: () => '通讯延迟，暂不可派遣',
  kind: (v) => KIND_ZH[String(v)] ?? String(v),
  playerOverride: () => '人工覆盖',
  autoApplied: () => '自动模式已执行建议',
  rejected: (v) => `拒绝：${String(v)}`,
};

const KIND_EN: Record<string, string> = { SCOUT: 'Scout', COURIER: 'Courier', LIFTER: 'Lifter' };
const EN: Record<string, (v: ReasonCode['v']) => string> = {
  people: (v) => `${String(v)} people`,
  vitalityLow: (v) => `low vitality ${String(v)}`,
  vitality: (v) => `vitality ${String(v)}`,
  fireNear: (v) => `fire within ${String(v)}m`,
  credibility: (v) => `credibility ${String(v)}%`,
  far: (v) => `long range ${String(v)}m`,
  ghostSuspect: () => 'suspected ghost',
  locked: () => 'locked by commander',
  unlocated: (v) => `position ±${String(v)}m`,
  smoke: (v) => `smoke ${String(v)}%`,
  assign: (v) => `assign ${String(v)}`,
  task: (v) => String(v),
  eta: (v) => `ETA ${String(v)}s`,
  battery: (v) => `battery margin ${String(v)}%`,
  lowCred: () => 'low credibility, verify first',
  needLocate: () => 'position unknown, search first',
  supply: (v) => `${String(v)} need supplies`,
  extract: (v) => `${String(v)} awaiting extraction`,
  hold: () => 'route blocked, holding',
  holdHazard: () => 'holding inside a no-fly zone, aborting',
  holdTimeout: () => 'target unreachable, aborting',
  replan: () => 'route crosses no-fly zone, replanning',
  lowBattery: (v) => `battery ${String(v)}% too low, forced return`,
  faultDisconnect: () => 'datalink lost, reconnect advised',
  faultGps: () => 'GPS drift, recalibrate advised',
  faultBattery: (v) => `battery dropped ${String(v)}%`,
  faultLag: () => 'comms lag, cannot dispatch',
  kind: (v) => KIND_EN[String(v)] ?? String(v),
  playerOverride: () => 'manual override',
  autoApplied: () => 'auto mode applied suggestion',
  rejected: (v) => `rejected: ${String(v)}`,
};

export function formatReason(r: ReasonCode, lang: Lang): string {
  const table = lang === 'zh' ? ZH : EN;
  const f = table[r.k];
  return f ? f(r.v) : r.k;
}

export function formatReasons(rs: readonly ReasonCode[], lang: Lang): string {
  return rs.map((r) => formatReason(r, lang)).join(' · ');
}
