import { keyLabel } from '../../config/settings';
import { getCtrl } from '../../game/session';
import { SENSOR_COOLDOWN, SENSOR_MAX, useStore, useT, type SensorState } from '../../state/store';

function Sensor({ which, s, label, keyCode }: { which: 'nv' | 'thermal'; s: SensorState; label: string; keyCode: string }) {
  const t = useT();
  const pct = s.active ? (s.energy / SENSOR_MAX) * 100 : s.cooldown > 0 ? (1 - s.cooldown / SENSOR_COOLDOWN) * 100 : 100;
  const status = s.active ? `${t('active')} ${Math.ceil(s.energy)}s` : s.cooldown > 0 ? `${t('cooldown')} ${Math.ceil(s.cooldown)}s` : t('ready');
  return (
    <button
      className={`panel sensor ${which} ${s.active ? 'on' : ''} ${s.cooldown > 0 ? 'cool' : ''}`}
      onClick={() => getCtrl()?.toggleSensor(which)}
      data-testid={`sensor-${which}`}
      aria-pressed={s.active}
    >
      <div className="n">
        <span>
          {label} <span className="kbd">{keyLabel(keyCode)}</span>
        </span>
        <span className={s.active ? 'green' : s.cooldown > 0 ? 'amber' : 'muted'}>{status}</span>
      </div>
      <div className="meter">
        <i style={{ width: `${pct}%` }} />
      </div>
    </button>
  );
}

/** Night vision / thermal energy & cooldown (R10.4). */
export function SensorBar() {
  const t = useT();
  const nv = useStore((s) => s.nv);
  const th = useStore((s) => s.thermal);
  const keys = useStore((s) => s.settings.keys);
  return (
    <div className="sensors">
      <Sensor which="nv" s={nv} label={t('nightVision')} keyCode={keys.nightVision} />
      <Sensor which="thermal" s={th} label={t('thermal')} keyCode={keys.thermal} />
    </div>
  );
}
