/** Driving HUD (R23): speed, stamina / battery, cargo, the E action and on-screen controls. */
import { useEffect } from 'react';
import { keyLabel } from '../../config/settings';
import { stateLabel } from '../../i18n';
import { SPECS } from '../../sim/drones/drone';
import { ACT_MAX_SPEED, DRONE_PILOT, UNIT_SPECS } from '../../sim/pilot/specs';
import { capsOf, pilotEntity, pilotOptions, speedOf } from '../../sim/pilot/pilot';
import { UNIT_NAME } from '../../render/unitMesh';
import { useStore, useT } from '../../state/store';
import { cmd } from '../actions';
import { runAction } from '../hotkeys';
import { pressKey, releaseAllKeys } from '../pilotKeys';

function HoldButton({ code, label, kbd, testid, className = '' }: { code: string; label: string; kbd: string; testid: string; className?: string }) {
  return (
    <button
      className={`btn sm ${className}`}
      data-testid={testid}
      onPointerDown={(e) => {
        pressKey(code, true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId); // keep the key held if the pointer slides off
        } catch {
          /* synthetic or already-released pointer */
        }
      }}
      onPointerUp={() => pressKey(code, false)}
      onPointerCancel={() => pressKey(code, false)}
    >
      {label} <span className="kbd">{kbd}</span>
    </button>
  );
}

export function PilotHud() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const keys = useStore((s) => s.settings.keys);
  const selected = useStore((s) => s.selected);
  const set = useStore((s) => s.set);
  const e = snap ? pilotEntity(snap) : null;
  const opts = snap && e ? pilotOptions(snap) : [];
  const best = opts[0];

  // highlight the signal the E key would act on
  useEffect(() => {
    if (best && (selected?.kind !== 'signal' || selected.id !== best.signalId)) set({ selected: { kind: 'signal', id: best.signalId } });
  }, [best?.signalId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!snap || !e) return null;
  const caps = capsOf(e);
  const speed = speedOf(e);
  const drone = e.kind === 'drone';
  const name = drone ? `${stateLabel(lang, e.d.kind)} ${e.d.id}` : `${UNIT_NAME[lang][e.u.kind]} ${e.u.id}`;
  const top = drone ? SPECS[e.d.kind].speed * DRONE_PILOT.boostMul : UNIT_SPECS[e.u.kind].boost;
  const vital = drone ? e.d.battery : e.u.health;
  const action = snap.pilot.action;
  const progress = action ? Math.min(1, (snap.tick - action.startedAt) / Math.max(1, action.until - action.startedAt)) : 0;
  const tooFast = Math.abs(speed) > ACT_MAX_SPEED;
  const boost = snap.pilot.input.boost && Math.abs(speed) > 0.2;
  const tone = (v: number) => (v < 25 ? 'low' : v < 50 ? 'mid' : '');
  return (
    <div className="panel pilot" data-testid="pilot-hud">
      <div className="pilot-h">
        <span className="pilot-dot" />
        <b data-testid="pilot-name">{name}</b>
        <span className="muted">{t('piloting')}</span>
        <span className="sp" />
        <button
          className="btn sm"
          onClick={() => {
            releaseAllKeys();
            cmd({ t: 'PILOT_RELEASE' });
          }}
          data-testid="pilot-release"
        >
          {t('pilotRelease')} <span className="kbd">{keyLabel(keys.pilot)}</span>
        </button>
      </div>
      <div className="pilot-stats">
        <div className="stat big">
          <span className="k">{t('speedK')}</span>
          <span className="v" data-testid="pilot-speed">
            {Math.round(Math.abs(speed) * 3.6)}
            <small> km/h{speed < -0.05 ? ' R' : ''}</small>
          </span>
          <div className="meter">
            <i className={boost ? 'boost' : ''} style={{ width: `${Math.min(100, (Math.abs(speed) / top) * 100)}%` }} />
          </div>
        </div>
        <div className="stat">
          <span className="k">{drone ? t('batteryK') : t('healthK')}</span>
          <span className="v">{Math.max(0, Math.round(vital))}%</span>
          <div className="meter">
            <i className={tone(vital)} style={{ width: `${Math.max(0, Math.min(100, vital))}%` }} />
          </div>
        </div>
        {caps.maxKits > 0 && (
          <div className="stat">
            <span className="k">{t('kitsK')}</span>
            <span className="v" data-testid="pilot-kits">
              {caps.kits}
              <small>/{caps.maxKits}</small>
            </span>
          </div>
        )}
        {caps.carry > 0 && (
          <div className="stat">
            <span className="k">{t('carryK')}</span>
            <span className="v" data-testid="pilot-carry">
              {caps.carrying}
              <small>/{caps.carry}</small>
            </span>
          </div>
        )}
        {drone && (
          <div className="stat">
            <span className="k">ALT</span>
            <span className="v">
              {Math.round(e.d.pos.y)}
              <small> m</small>
            </span>
          </div>
        )}
      </div>
      <div className={`pilot-act ${action ? 'working' : best ? 'ready' : ''}`} data-testid="pilot-act">
        {action ? (
          <>
            <span>
              {t(`act_${action.kind}` as 'act_VERIFY')} · {action.signalId} · {t('actWorking')}
            </span>
            <div className="meter">
              <i style={{ width: `${progress * 100}%` }} />
            </div>
          </>
        ) : best ? (
          <button className="btn sm on" onClick={() => cmd({ t: 'PILOT_ACT' })} data-testid="pilot-act-btn" disabled={tooFast}>
            <span className="kbd">E</span> {t(`act_${best.kind}` as 'act_VERIFY')} {best.signalId} · {Math.round(best.dist)} m{tooFast ? ` · ${t('stopFirst')}` : ''}
          </button>
        ) : (
          <span className="muted">{caps.carrying > 0 ? t('baseHint') : t('noTarget')}</span>
        )}
      </div>
      <div className="pilot-ctrls">
        <HoldButton code="KeyW" label={t('accel')} kbd="W" testid="pilot-accel" />
        <HoldButton code="KeyS" label={t('decel')} kbd="S" testid="pilot-decel" />
        <HoldButton code="KeyX" label={t('stopK')} kbd="X" testid="pilot-stop" />
        {drone && <HoldButton code="KeyQ" label={t('liftUp')} kbd="Q" testid="pilot-up" />}
        {drone && <HoldButton code="KeyZ" label={t('liftDown')} kbd="Z" testid="pilot-down" />}
        <button className="btn sm red" onClick={() => runAction('abort')} data-testid="pilot-abort">
          {t('abortK')} <span className="kbd">{keyLabel(keys.abort)}</span>
        </button>
      </div>
      <div className="pilot-keys muted">
        {t('pilotKeys')}
        {drone ? ` · ${t('droneKeys')}` : ''}
      </div>
    </div>
  );
}
