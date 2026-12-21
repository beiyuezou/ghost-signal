/**
 * Piloting controls (R23). Held keys are folded into one PilotInput and handed to the controller,
 * which records only changes. HUD buttons press the same virtual keys, so mouse and keyboard agree.
 * Movement keys are fixed (WASD / arrows); P and Backspace are rebindable actions.
 */
import { useEffect } from 'react';
import { getCtrl } from '../game/session';
import type { PilotInput, WorldState } from '../sim/types';
import { useStore } from '../state/store';
import { cmd } from './actions';

/** Keys owned by the pilot while driving; other shortcuts on these keys are suspended. */
export const PILOT_KEYS: ReadonlySet<string> = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'KeyX', 'KeyQ', 'KeyZ', 'KeyE', 'Tab', 'KeyV',
]);
const MOVE_KEYS: ReadonlySet<string> = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyX', 'KeyQ', 'KeyZ']);

const held = new Set<string>();

export function isPiloting(): boolean {
  const st = useStore.getState();
  return !!st.snap?.pilot.target && !st.replayMode && st.snap.status === 'running';
}

export function currentInput(): PilotInput {
  const has = (...k: string[]) => k.some((x) => held.has(x));
  const tri = (a: boolean, b: boolean): -1 | 0 | 1 => (a && !b ? 1 : b && !a ? -1 : 0);
  return {
    throttle: tri(has('KeyW', 'ArrowUp'), has('KeyS', 'ArrowDown')),
    steer: tri(has('KeyD', 'ArrowRight'), has('KeyA', 'ArrowLeft')),
    lift: tri(has('KeyQ'), has('KeyZ')),
    boost: has('ShiftLeft', 'ShiftRight'),
    brake: has('KeyX'),
  };
}

/** Send the current key state (also after switching vehicles, so held keys keep working). */
export function resendInput(): void {
  getCtrl()?.pilotInput(currentInput());
}

/** Virtual key for HUD buttons (pointer down / up). */
export function pressKey(code: string, down: boolean): void {
  if (down) held.add(code);
  else held.delete(code);
  resendInput();
}

export function releaseAllKeys(): void {
  if (!held.size) return;
  held.clear();
  resendInput();
}

/** Everything the player can take over: ground units first, then drones. */
export function vehicles(s: WorldState): { kind: 'unit' | 'drone'; id: string; ok: boolean }[] {
  return [
    ...s.units.map((u) => ({ kind: 'unit' as const, id: u.id, ok: u.state === 'READY' })),
    ...s.drones.map((d) => ({ kind: 'drone' as const, id: d.id, ok: d.state !== 'LOST' && d.state !== 'FAULT' })),
  ];
}

export function takeVehicle(kind: 'unit' | 'drone', id: string): void {
  const st = useStore.getState();
  if (cmd({ t: 'PILOT_TAKE', target: { kind, id } }) === null) {
    st.set({ pickerOpen: false, following: null, chaseCam: true });
    resendInput();
  }
}

function nextVehicle(): void {
  const snap = useStore.getState().snap;
  if (!snap) return;
  const list = vehicles(snap).filter((v) => v.ok);
  const t = snap.pilot.target;
  const i = t ? list.findIndex((v) => v.kind === t.kind && v.id === t.id) : -1;
  const n = list[(i + 1) % list.length];
  if (n && (!t || n.id !== t.id)) takeVehicle(n.kind, n.id);
}

export function usePilotKeys(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const typing = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      return !!tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'SELECT' || tgt.tagName === 'TEXTAREA');
    };
    const onDown = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !isPiloting()) return;
      const st = useStore.getState();
      if (st.modal || st.pauseMenu) return;
      if (MOVE_KEYS.has(e.code)) {
        e.preventDefault();
        if (!held.has(e.code)) pressKey(e.code, true);
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        if (!e.repeat) cmd({ t: 'PILOT_ACT' });
      } else if (e.code === 'Tab') {
        e.preventDefault();
        if (!e.repeat) nextVehicle();
      } else if (e.code === 'KeyV') {
        e.preventDefault();
        if (!e.repeat) st.set({ chaseCam: !st.chaseCam });
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (held.has(e.code)) pressKey(e.code, false);
    };
    const onBlur = () => releaseAllKeys();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      held.clear();
    };
  }, [enabled]);
}
