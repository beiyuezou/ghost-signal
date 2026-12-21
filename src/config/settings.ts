/** Player settings and default key bindings (R14.2, R16.3, R17). */

export type Quality = 'low' | 'medium' | 'high';
export type Lang = 'zh' | 'en';
export type TimeSetting = 'auto' | 'dawn' | 'day' | 'dusk' | 'night';
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
/** UI skin: 'seoul' (frosted glass, default) or 'crt' (the original green terminal). */
export type Theme = 'seoul' | 'crt';
const TIME_VALUES: readonly TimeSetting[] = ['auto', 'dawn', 'day', 'dusk', 'night'];
const SEASON_VALUES: readonly Season[] = ['spring', 'summer', 'autumn', 'winter'];

export type Action =
  | 'pause'
  | 'speed1'
  | 'speed2'
  | 'speed4'
  | 'nightVision'
  | 'thermal'
  | 'follow'
  | 'acceptPlan'
  | 'toggleMode'
  | 'blackBox'
  | 'recall'
  | 'reconnect'
  | 'markGhost'
  | 'cancelMission'
  | 'nextDrone'
  | 'nextSignal'
  | 'priorityUp'
  | 'priorityDown'
  | 'unlockPriority'
  | 'centerBase'
  | 'help'
  | 'cycleTime'
  | 'cycleSeason'
  | 'pilot'
  | 'abort'
  | 'menu';

export const ACTIONS: readonly Action[] = [
  'pause', 'speed1', 'speed2', 'speed4', 'nightVision', 'thermal', 'follow', 'acceptPlan', 'toggleMode', 'blackBox',
  'recall', 'reconnect', 'markGhost', 'cancelMission', 'nextDrone', 'nextSignal', 'priorityUp', 'priorityDown',
  'unlockPriority', 'centerBase', 'cycleTime', 'cycleSeason', 'pilot', 'abort', 'help', 'menu',
];

export const DEFAULT_KEYS: Record<Action, string> = {
  pause: 'Space',
  speed1: 'Digit1',
  speed2: 'Digit2',
  speed4: 'Digit3',
  nightVision: 'KeyN',
  thermal: 'KeyT',
  follow: 'KeyF',
  acceptPlan: 'Enter',
  toggleMode: 'KeyM',
  blackBox: 'KeyB',
  recall: 'KeyR',
  reconnect: 'KeyC',
  markGhost: 'KeyG',
  cancelMission: 'KeyX',
  nextDrone: 'Tab',
  nextSignal: 'KeyQ',
  priorityUp: 'BracketRight',
  priorityDown: 'BracketLeft',
  unlockPriority: 'KeyL',
  centerBase: 'KeyV',
  help: 'KeyH',
  cycleTime: 'KeyE',
  cycleSeason: 'KeyY',
  pilot: 'KeyP',
  abort: 'Backspace',
  menu: 'Escape',
};

export interface Settings {
  schemaVersion: number;
  quality: Quality;
  autoQuality: boolean;
  musicVolume: number;
  sfxVolume: number;
  voiceVolume: number;
  fxIntensity: number; // 0..1, 0 disables glitch effects
  reduceFlashing: boolean;
  crtOverlay: boolean;
  theme: Theme;
  uiScale: number; // 1..1.5
  lang: Lang;
  /** visual only: never affects the simulation */
  timeOfDay: TimeSetting;
  season: Season;
  keys: Record<Action, string>;
}

export const SETTINGS_VERSION = 2;

export function defaultSettings(): Settings {
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    schemaVersion: SETTINGS_VERSION,
    quality: 'medium',
    autoQuality: true,
    musicVolume: 0.5,
    sfxVolume: 0.7,
    voiceVolume: 0.6,
    fxIntensity: reduced ? 0.3 : 0.8,
    reduceFlashing: reduced,
    crtOverlay: false,
    theme: 'seoul',
    uiScale: 1,
    lang: 'zh',
    timeOfDay: 'auto',
    season: 'autumn',
    keys: { ...DEFAULT_KEYS },
  };
}

/** Merge unknown/old data into a valid Settings object. */
export function sanitizeSettings(raw: unknown): Settings {
  const d = defaultSettings();
  if (typeof raw !== 'object' || raw === null) return d;
  const o = raw as Partial<Settings>;
  const num = (v: unknown, lo: number, hi: number, def: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def);
  const keys = { ...d.keys };
  // v1 → v2: the full-screen CRT filter is now off by default (it blurred the 3D view)
  const v1 = o.schemaVersion === 1;
  if (o.keys && typeof o.keys === 'object') {
    for (const a of ACTIONS) {
      const k = (o.keys as Record<string, unknown>)[a];
      if (typeof k === 'string' && k.length > 0) keys[a] = k;
    }
  }
  return {
    schemaVersion: SETTINGS_VERSION,
    quality: o.quality === 'low' || o.quality === 'medium' || o.quality === 'high' ? o.quality : d.quality,
    autoQuality: typeof o.autoQuality === 'boolean' ? o.autoQuality : d.autoQuality,
    musicVolume: num(o.musicVolume, 0, 1, d.musicVolume),
    sfxVolume: num(o.sfxVolume, 0, 1, d.sfxVolume),
    voiceVolume: num(o.voiceVolume, 0, 1, d.voiceVolume),
    fxIntensity: num(o.fxIntensity, 0, 1, d.fxIntensity),
    reduceFlashing: typeof o.reduceFlashing === 'boolean' ? o.reduceFlashing : d.reduceFlashing,
    crtOverlay: !v1 && typeof o.crtOverlay === 'boolean' ? o.crtOverlay : d.crtOverlay,
    theme: o.theme === 'crt' || o.theme === 'seoul' ? o.theme : d.theme,
    uiScale: num(o.uiScale, 1, 1.5, d.uiScale),
    lang: o.lang === 'en' ? 'en' : 'zh',
    timeOfDay: TIME_VALUES.includes(o.timeOfDay as TimeSetting) ? (o.timeOfDay as TimeSetting) : d.timeOfDay,
    season: SEASON_VALUES.includes(o.season as Season) ? (o.season as Season) : d.season,
    keys,
  };
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = { Space: 'Space', Enter: 'Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Bksp', ShiftLeft: 'Shift', BracketLeft: '[', BracketRight: ']', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  return map[code] ?? code;
}
