/** Vehicle picker (R23): the ground team and the drone fleet, click one to drive it. */
import { stateLabel } from '../../i18n';
import { UNIT_GLYPH, UNIT_NAME } from '../../render/unitMesh';
import { KIND_GLYPH } from '../../render/util';
import { UNIT_SPECS } from '../../sim/pilot/specs';
import { useStore, useT } from '../../state/store';
import { cmd } from '../actions';
import { takeVehicle } from '../pilotKeys';

export function VehiclePicker() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const set = useStore((s) => s.set);
  if (!snap) return null;
  const cur = snap.pilot.target;
  return (
    <div className="panel picker" data-testid="vehicle-picker">
      <div className="panel-h">
        {t('pickerTitle')}
        <span className="sp" />
        <button className="btn sm" onClick={() => set({ pickerOpen: false })} aria-label={t('close')} data-testid="picker-close">
          ×
        </button>
      </div>
      <div className="body">
        <p className="muted note">{t('pickerHint')}</p>
        <div className="lbl">{t('groundTeam')}</div>
        <div className="vgrid">
          {snap.units.map((u) => {
            const sp = UNIT_SPECS[u.kind];
            const ok = u.state === 'READY';
            return (
              <button key={u.id} className={`vcard ${cur?.id === u.id ? 'on' : ''}`} disabled={!ok} onClick={() => takeVehicle('unit', u.id)} data-testid={`pick-${u.id}`} data-kind={u.kind}>
                <span className="vg">{UNIT_GLYPH[u.kind]}</span>
                <span className="vn">{UNIT_NAME[lang][u.kind]}</span>
                <span className="vs">{ok ? `${Math.round(sp.max * 3.6)}–${Math.round(sp.boost * 3.6)} km/h` : t('unitDown')}</span>
                <span className="vs">
                  {sp.kits > 0 ? `${t('kitsK')} ${sp.kits}` : ''}
                  {sp.carry > 0 ? ` · ${t('carryK')} ${sp.carry}` : ''}
                </span>
              </button>
            );
          })}
        </div>
        <div className="lbl">{t('airFleet')}</div>
        <div className="vgrid">
          {snap.drones.map((d) => {
            const ok = d.state !== 'LOST' && d.state !== 'FAULT';
            return (
              <button key={d.id} className={`vcard ${cur?.id === d.id ? 'on' : ''}`} disabled={!ok} onClick={() => takeVehicle('drone', d.id)} data-testid={`pick-${d.id}`} data-kind={d.kind}>
                <span className="vg">{KIND_GLYPH[d.kind]}</span>
                <span className="vn">
                  {stateLabel(lang, d.kind)} {d.id}
                </span>
                <span className="vs">
                  {stateLabel(lang, d.state)} · {Math.round(d.battery)}%
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AbortOverlay() {
  const t = useT();
  const piloting = useStore((s) => !!s.snap?.pilot.target);
  const set = useStore((s) => s.set);
  return (
    <div className="abort-back" data-testid="abort-overlay">
      <div className="panel abort">
        <div className="abort-icon" aria-hidden>
          ||
        </div>
        <h2>{t('abortedTitle')}</h2>
        <p className="muted">{t('abortedBody')}</p>
        <div className="abort-acts">
          <button className="btn on" onClick={() => set({ aborted: false, paused: false })} data-testid="abort-resume" autoFocus>
            {t('resume')}
          </button>
          {piloting && (
            <button
              className="btn"
              onClick={() => {
                cmd({ t: 'PILOT_RELEASE' });
                set({ aborted: false, paused: false });
              }}
              data-testid="abort-release"
            >
              {t('releaseResume')}
            </button>
          )}
          <button className="btn" onClick={() => set({ aborted: false, screen: 'menu' })} data-testid="abort-menu">
            {t('backToMenu')}
          </button>
        </div>
      </div>
    </div>
  );
}
