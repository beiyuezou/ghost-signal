/** Wires controller, renderer, audio and persistence together for one play session. */
import { getLevel, LEVELS } from '../config/levels';
import { Ambience } from '../audio/ambience';
import { playSfx, speak } from '../audio/sfx';
import { initAudio, setVolumes } from '../audio/synth';
import { saveReplay } from '../persistence/db';
import { Renderer } from '../render/scene';
import type { ReplayFile } from '../sim/blackbox/serialize';
import { serializeReplay } from '../sim/blackbox/serialize';
import { missionStars, rescueRate, stars } from '../sim/scoring';
import { UNIT_PREFIX } from '../sim/pilot/specs';
import { THERMAL_RANGE } from '../sim/signals/ghost';
import { WIN_RATE } from '../sim/step';
import type { Vec3 } from '../sim/types';
import { useStore } from '../state/store';
import { GameController } from './controller';
import type { Reactor } from './reactions';

let ctrl: GameController | null = null;
let renderer: Renderer | null = null;
export const ambience = new Ambience();

export const getCtrl = (): GameController | null => ctrl;
export const getRenderer = (): Renderer | null => renderer;

export function ensureAudio(): void {
  const b = initAudio();
  const s = useStore.getState().settings;
  if (b) setVolumes(s.musicVolume, s.sfxVolume, s.voiceVolume);
}

const reactor: Reactor = {
  sfx: (n, p) => playSfx(n, p),
  voice: (k) => {
    const s = useStore.getState().settings;
    speak(k, s.lang, s.voiceVolume);
  },
  rescueFx: (p) => renderer?.rescueFx(p),
  ghostFx: (p) => renderer?.ghostFx(p),
  dustFx: (p) => renderer?.dustFx(p),
  scanFx: (p, r) => renderer?.scanFx(p, r),
  glitch: (i) => renderer?.glitch(i),
  onFinish: (c) => onFinish(c),
};

function pickGround(p: Vec3): void {
  const st = useStore.getState();
  const c = ctrl;
  if (!c) return;
  if (st.viewMode === 'thermal' && !c.isReplay) {
    c.command({ t: 'THERMAL_SCAN', pos: { x: Math.round(p.x * 10) / 10, y: 0, z: Math.round(p.z * 10) / 10 } });
    return;
  }
  const snap = st.snap;
  if (!snap) return;
  let best: { id: string; d: number } | null = null;
  for (const s of snap.signals) {
    if (s.firstSeen < 0) continue;
    const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z);
    if (d <= Math.max(10, s.errorRadius) && (!best || d < best.d)) best = { id: s.id, d };
  }
  st.set({ selected: best ? { kind: 'signal', id: best.id } : null });
}

export function mountGame(container: HTMLElement, levelId: string, seed: number, replay?: ReplayFile, variant = 0): GameController {
  unmountGame();
  ensureAudio();
  const cfg = getLevel(levelId);
  renderer = new Renderer(container, {
    drone: (id) => useStore.getState().set({ selected: { kind: 'drone', id } }),
    signal: (id) => useStore.getState().set({ selected: { kind: 'signal', id } }),
    ground: pickGround,
    hover: () => undefined,
  });
  let sweepLast = -1;
  renderer.onFrameHook = (cam, cur) => {
    const f = cam.getWorldDirection(cam.position.clone().set(0, 0, 0));
    ambience.update(cam.position, f, cur.drones);
    const sweep = cur.tick % 40;
    if (sweep < sweepLast) ambience.sweep();
    sweepLast = sweep;
  };
  const st = useStore.getState();
  st.set({
    levelId,
    seed,
    paused: false,
    speed: 1,
    viewMode: 'normal',
    nv: { active: false, energy: 20, cooldown: 0 },
    thermal: { active: false, energy: 20, cooldown: 0 },
    selected: null,
    following: null,
    pickerOpen: false,
    aborted: false,
    chaseCam: true,
    viewTick: null,
    replayMode: !!replay,
    replayProgress: null,
    result: null,
    pauseMenu: false,
    perfHint: false,
    tutorialStep: cfg.tutorial ? 1 : 0,
    radarClicked: false,
    blackBoxOpen: true,
  });
  ctrl = new GameController(cfg, seed, renderer, reactor, replay, variant);
  ctrl.start();
  // mission mode starts behind the wheel (recorded like any other command, so replays match)
  if (cfg.objective && !replay) ctrl.command({ t: 'PILOT_TAKE', target: { kind: 'unit', id: `${UNIT_PREFIX[cfg.objective.start]}-1` } });
  ambience.start();
  return ctrl;
}

export function unmountGame(): void {
  ctrl?.dispose();
  ctrl = null;
  renderer?.dispose();
  renderer = null;
  ambience.stop();
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

function onFinish(c: GameController): void {
  const st = useStore.getState();
  const s = c.cur;
  const rate = rescueRate(s.score);
  const star = c.cfg.objective ? missionStars(s) : stars(s.score);
  const prev = st.progress.best[c.cfg.id];
  const newBest = !prev || s.score.total > prev.score;
  st.updateProgress((p) => {
    const best = { ...p.best };
    if (newBest) best[c.cfg.id] = { score: s.score.total, stars: Math.max(star, prev?.stars ?? 0), rate: Math.max(rate, prev?.rate ?? 0) };
    const unlocked = new Set(p.unlocked);
    if (rate >= WIN_RATE) for (const l of LEVELS) if (l.unlockRequires === c.cfg.id) unlocked.add(l.id);
    return { ...p, best, unlocked: [...unlocked], tutorialDone: p.tutorialDone || c.cfg.tutorial };
  });
  const file = c.exportReplay();
  void saveReplay({ id: `${file.createdAt}-${c.cfg.id}`, levelId: c.cfg.id, seed: c.seed, createdAt: file.createdAt, score: s.score.total, status: s.status, json: serializeReplay(file) });
  st.set({ result: { levelId: c.cfg.id, seed: c.seed, state: s, newBest, fromReplay: false, verified: null } });
  setTimeout(() => {
    if (ctrl === c && useStore.getState().screen === 'game') useStore.getState().set({ screen: 'results' });
  }, 2200);
}

export function downloadText(name: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const THERMAL_M = THERMAL_RANGE;
