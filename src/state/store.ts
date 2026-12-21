/** Zustand store: UI state + read-only simulation snapshot for the HUD. */
import { create } from 'zustand';
import { defaultSettings, type Settings } from '../config/settings';
import { translate, type StringKey } from '../i18n';
import { defaultProgress, saveProgress, saveSettings, type Progress } from '../persistence/db';
import type { EventSource, WorldState } from '../sim/types';
import type { ReplayFile } from '../sim/blackbox/serialize';

export type Screen = 'boot' | 'warning' | 'menu' | 'levels' | 'settings' | 'replays' | 'game' | 'results';
export type ViewMode = 'normal' | 'nv' | 'thermal';

export interface SensorState {
  active: boolean;
  energy: number; // seconds of use left (max 20)
  cooldown: number; // seconds until usable again
}

export interface Selection {
  kind: 'drone' | 'signal';
  id: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'danger' | 'ok';
}

export interface ResultInfo {
  levelId: string;
  seed: number;
  state: WorldState;
  newBest: boolean;
  fromReplay: boolean;
  verified: boolean | null;
}

export interface Launch {
  levelId: string;
  seed: number;
  replay: ReplayFile | null;
  nonce: number;
}

export interface GameStore {
  screen: Screen;
  launch: Launch | null;
  settings: Settings;
  progress: Progress;
  fatal: string | null;
  // session
  levelId: string | null;
  seed: number;
  snap: WorldState | null;
  liveTick: number;
  logVersion: number;
  paused: boolean;
  speed: 1 | 2 | 4;
  viewMode: ViewMode;
  nv: SensorState;
  thermal: SensorState;
  selected: Selection | null;
  following: string | null;
  blackBoxOpen: boolean;
  bbSources: EventSource[] | null;
  bbType: string | null;
  viewTick: number | null;
  replayMode: boolean;
  replayProgress: number | null;
  pauseMenu: boolean;
  helpOpen: boolean;
  perfHint: boolean;
  toasts: Toast[];
  tutorialStep: number;
  radarClicked: boolean;
  hoverGround: { x: number; z: number } | null;
  /** piloting UI: vehicle picker open, chase camera on, game aborted (paused via Backspace) */
  pickerOpen: boolean;
  chaseCam: boolean;
  aborted: boolean;
  result: ResultInfo | null;
  loading: boolean;
  modal: 'settings' | 'replays' | 'help' | null;
  // actions
  set: (p: Partial<GameStore>) => void;
  t: (k: StringKey) => string;
  toast: (text: string, tone?: Toast['tone']) => void;
  updateSettings: (p: Partial<Settings>) => void;
  updateProgress: (fn: (p: Progress) => Progress) => void;
}

let toastId = 1;
export const SENSOR_MAX = 20;
export const SENSOR_COOLDOWN = 10;

export const useStore = create<GameStore>((set, get) => ({
  screen: 'boot',
  launch: null,
  settings: defaultSettings(),
  progress: defaultProgress(),
  fatal: null,
  levelId: null,
  seed: 0,
  snap: null,
  liveTick: 0,
  logVersion: 0,
  paused: false,
  speed: 1,
  viewMode: 'normal',
  nv: { active: false, energy: SENSOR_MAX, cooldown: 0 },
  thermal: { active: false, energy: SENSOR_MAX, cooldown: 0 },
  selected: null,
  following: null,
  blackBoxOpen: true,
  bbSources: null,
  bbType: null,
  viewTick: null,
  replayMode: false,
  replayProgress: null,
  pauseMenu: false,
  helpOpen: false,
  perfHint: false,
  toasts: [],
  tutorialStep: 0,
  radarClicked: false,
  hoverGround: null,
  pickerOpen: false,
  chaseCam: true,
  aborted: false,
  result: null,
  loading: false,
  modal: null,
  set: (p) => set(p),
  t: (k) => translate(get().settings.lang, k),
  toast: (text, tone = 'info') => {
    const id = toastId++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 3800);
  },
  updateSettings: (p) => {
    const settings = { ...get().settings, ...p };
    set({ settings });
    void saveSettings(settings);
  },
  updateProgress: (fn) => {
    const progress = fn(get().progress);
    set({ progress });
    void saveProgress(progress);
  },
}));

export const useT = (): ((k: StringKey) => string) => {
  const lang = useStore((s) => s.settings.lang);
  return (k: StringKey) => translate(lang, k);
};
