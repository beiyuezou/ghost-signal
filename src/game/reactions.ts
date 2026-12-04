/** Maps black-box events to audio-visual feedback (sound, voice, 3D fx, toasts). */
import type { BlackBoxEvent, Vec3, WorldState } from '../sim/types';
import { useStore } from '../state/store';
import type { GameController } from './controller';

export type SfxName =
  | 'click'
  | 'error'
  | 'blip'
  | 'confirm'
  | 'ghost'
  | 'rescue'
  | 'alarm'
  | 'crash'
  | 'rumble'
  | 'collapse'
  | 'warning'
  | 'radio'
  | 'plan'
  | 'nvOn'
  | 'thermalOn'
  | 'scan';

export type VoiceKey = 'newSignal' | 'ghost' | 'rescue' | 'droneLost' | 'fault' | 'aftershock' | 'confirmed';

export interface Reactor {
  sfx(name: SfxName, pos?: Vec3): void;
  voice(key: VoiceKey): void;
  rescueFx(pos: Vec3): void;
  ghostFx(pos: Vec3): void;
  dustFx(pos: Vec3): void;
  scanFx(pos: Vec3, radius: number): void;
  glitch(intensity: number): void;
  onFinish(ctrl: GameController): void;
}

export function reactToEvents(r: Reactor, events: readonly BlackBoxEvent[], s: WorldState): void {
  let blip = false;
  for (const e of events) {
    const p = e.payload as Record<string, unknown>;
    switch (e.type) {
      case 'SIGNAL_DETECTED':
        blip = true;
        r.voice('newSignal');
        break;
      case 'SIGNAL_CONFIRMED':
        r.sfx('confirm');
        r.voice('confirmed');
        break;
      case 'SIGNAL_GHOST': {
        const sig = s.signals.find((x) => x.id === p.signalId);
        r.sfx('ghost');
        r.voice('ghost');
        if (sig) r.ghostFx(sig.pos);
        break;
      }
      case 'VICTIM_EXTRACTED':
        r.sfx('rescue', p.pos as Vec3);
        r.rescueFx(p.pos as Vec3);
        r.voice('rescue');
        break;
      case 'FAULT':
        r.sfx('alarm');
        r.glitch(0.85);
        r.voice('fault');
        break;
      case 'DRONE_LOST': {
        r.sfx('crash', p.pos as Vec3);
        r.glitch(1);
        r.voice('droneLost');
        const st = useStore.getState();
        st.toast(`${String(p.droneId)} · ${st.t('lost')}`, 'danger');
        break;
      }
      case 'AFTERSHOCK':
        r.sfx('rumble');
        r.glitch(0.5);
        r.voice('aftershock');
        break;
      case 'COLLAPSE': {
        const b = s.city.buildings.find((x) => x.id === p.buildingId);
        r.sfx('collapse', b ? { x: b.x + b.w / 2, y: 0, z: b.z + b.d / 2 } : undefined);
        if (b) r.dustFx({ x: b.x + b.w / 2, y: 0, z: b.z + b.d / 2 });
        break;
      }
      case 'COLLAPSE_WARNING':
        r.sfx('warning');
        break;
      case 'MISSION_ACTIVE':
        r.sfx('radio');
        break;
      case 'PLAN_PROPOSED':
        r.sfx('plan');
        break;
      case 'LOW_BATTERY_RECALL':
        r.sfx('alarm');
        r.glitch(0.4);
        break;
      case 'THERMAL_RESULT':
        r.sfx('scan');
        r.scanFx(p.pos as Vec3, 40);
        break;
      default:
        break;
    }
  }
  if (blip) r.sfx('blip');
}
