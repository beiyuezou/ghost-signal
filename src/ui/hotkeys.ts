/** Keyboard shortcuts for every command (R14.2), resolved through rebindable settings. */
import { useEffect } from 'react';
import type { Action } from '../config/settings';
import { getCtrl, getRenderer } from '../game/session';
import { canReconnect } from '../sim/drones/faults';
import { useStore } from '../state/store';
import { cmd } from './actions';
import { nextOf, SEASONS, TIMES } from '../render/envModel';
import { SEASON_LABEL, TIME_LABEL } from './hud/EnvPanel';
import { isPiloting, PILOT_KEYS, releaseAllKeys, takeVehicle } from './pilotKeys';

export function runAction(a: Action): void {
  const st = useStore.getState();
  const snap = st.snap;
  const c = getCtrl();
  if (!snap || !c) return;
  const selDrone = st.selected?.kind === 'drone' ? snap.drones.find((d) => d.id === st.selected?.id) : undefined;
  const selSig = st.selected?.kind === 'signal' ? snap.signals.find((s) => s.id === st.selected?.id) : undefined;
  const live = !st.replayMode && snap.status === 'running';
  switch (a) {
    case 'pause':
      if (st.replayMode || snap.status !== 'running') c.setReplayPlaying(!c.replayIsPlaying);
      else st.set({ paused: !st.paused, aborted: false });
      break;
    case 'pilot':
      if (!live) break;
      if (snap.pilot.target) {
        releaseAllKeys();
        cmd({ t: 'PILOT_RELEASE' });
      } else if (selDrone && selDrone.state !== 'LOST') takeVehicle('drone', selDrone.id);
      else st.set({ pickerOpen: !st.pickerOpen });
      break;
    case 'abort':
      // 中止 = pause with a resume card; pressing it again (or Space) continues
      if (!live) break;
      if (st.aborted) st.set({ aborted: false, paused: false });
      else {
        releaseAllKeys();
        st.set({ aborted: true, paused: true, pickerOpen: false });
      }
      break;
    case 'speed1':
      st.set({ speed: 1, paused: false });
      break;
    case 'speed2':
      st.set({ speed: 2, paused: false });
      break;
    case 'speed4':
      st.set({ speed: 4, paused: false });
      break;
    case 'nightVision':
      c.toggleSensor('nv');
      break;
    case 'thermal':
      c.toggleSensor('thermal');
      break;
    case 'follow':
      if (selDrone) st.set({ following: st.following === selDrone.id ? null : selDrone.id });
      else if (st.following) st.set({ following: null });
      break;
    case 'acceptPlan':
      if (live) cmd({ t: 'ACCEPT_PLAN' });
      break;
    case 'toggleMode':
      if (live) cmd({ t: 'SET_MODE', mode: snap.mode === 'AUTO' ? 'MANUAL' : 'AUTO' });
      break;
    case 'blackBox':
      st.set({ blackBoxOpen: !st.blackBoxOpen });
      break;
    case 'recall':
      if (selDrone && live) cmd({ t: 'RECALL', droneId: selDrone.id });
      break;
    case 'reconnect':
      if (selDrone && live && canReconnect(selDrone)) cmd({ t: 'RECONNECT', droneId: selDrone.id });
      else if (live) {
        const f = snap.drones.find((d) => canReconnect(d));
        if (f) cmd({ t: 'RECONNECT', droneId: f.id });
      }
      break;
    case 'markGhost':
      if (selSig && live) cmd({ t: 'MARK_GHOST', signalId: selSig.id });
      break;
    case 'cancelMission': {
      if (!live) break;
      const m = selDrone?.missionId ? snap.missions.find((x) => x.id === selDrone.missionId) : selSig ? snap.missions.find((x) => x.targetSignalId === selSig.id && (x.status === 'PROPOSED' || x.status === 'ACTIVE')) : undefined;
      if (m) cmd({ t: 'CANCEL_MISSION', missionId: m.id });
      break;
    }
    case 'nextDrone': {
      const list = snap.drones.filter((d) => d.state !== 'LOST');
      if (!list.length) break;
      const i = selDrone ? list.findIndex((d) => d.id === selDrone.id) : -1;
      const d = list[(i + 1) % list.length];
      if (d) {
        st.set({ selected: { kind: 'drone', id: d.id } });
        getRenderer()?.focus(d.pos);
      }
      break;
    }
    case 'nextSignal': {
      const list = snap.signals.filter((s) => s.state === 'DETECTED' || s.state === 'CONFIRMED').sort((x, y) => (y.priority?.score ?? 0) - (x.priority?.score ?? 0));
      if (!list.length) break;
      const i = selSig ? list.findIndex((s) => s.id === selSig.id) : -1;
      const s = list[(i + 1) % list.length];
      if (s) {
        st.set({ selected: { kind: 'signal', id: s.id }, following: null });
        getRenderer()?.focus(s.pos);
      }
      break;
    }
    case 'priorityUp':
    case 'priorityDown':
      if (selSig && live) cmd({ t: 'SET_PRIORITY', signalId: selSig.id, score: Math.max(0, Math.min(100, (selSig.priority?.score ?? 0) + (a === 'priorityUp' ? 10 : -10))) });
      break;
    case 'unlockPriority':
      if (selSig?.priority?.lockedByPlayer && live) cmd({ t: 'UNLOCK_PRIORITY', signalId: selSig.id });
      break;
    case 'centerBase':
      st.set({ following: null });
      getRenderer()?.focus(snap.city.base);
      break;
    case 'help':
      st.set({ modal: st.modal === 'help' ? null : 'help' });
      break;
    case 'cycleTime': {
      const v = nextOf(TIMES, st.settings.timeOfDay);
      st.updateSettings({ timeOfDay: v });
      st.toast(`${st.settings.lang === 'zh' ? '时间' : 'Time'}：${TIME_LABEL[st.settings.lang][v]}`, 'ok');
      break;
    }
    case 'cycleSeason': {
      const v = nextOf(SEASONS, st.settings.season);
      st.updateSettings({ season: v });
      st.toast(`${st.settings.lang === 'zh' ? '季节' : 'Season'}：${SEASON_LABEL[st.settings.lang][v]}`, 'ok');
      break;
    }
    case 'menu':
      if (st.modal) st.set({ modal: null });
      else if (st.pickerOpen) st.set({ pickerOpen: false });
      else if (st.aborted) st.set({ aborted: false, paused: false });
      else if (st.pauseMenu) st.set({ pauseMenu: false, paused: false });
      else if (live) st.set({ pauseMenu: true, paused: true });
      else st.set({ selected: null });
      break;
  }
}

export function useHotkeys(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA')) return;
      if ((window as unknown as { __rebinding?: boolean }).__rebinding) return;
      const st = useStore.getState();
      if (st.modal === 'settings' && e.code !== st.settings.keys.menu) return;
      const keys = st.settings.keys;
      const action = (Object.keys(keys) as Action[]).find((a) => keys[a] === e.code);
      if (!action) return;
      if (st.pauseMenu && action !== 'menu') return;
      // while driving, WASD / E / Tab / V / Shift / X / Q / Z belong to the vehicle (see pilotKeys)
      if (PILOT_KEYS.has(e.code) && isPiloting()) return;
      e.preventDefault();
      runAction(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
