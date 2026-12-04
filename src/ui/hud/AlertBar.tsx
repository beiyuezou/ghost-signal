import { stateLabel } from '../../i18n';
import type { Command } from '../../sim/types';
import { getRenderer } from '../../game/session';
import { useStore, useT } from '../../state/store';
import { cmd } from '../actions';

/** Fault / Watchdog alerts with executable actions (R11.2, R11.3). */
export function AlertBar() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const replay = useStore((s) => s.replayMode);
  if (!snap || replay) return null;
  const alerts = snap.alerts.filter((a) => !a.resolved).slice(-4);
  if (alerts.length === 0) return null;
  const label = (c: Command) => (c.t === 'RECONNECT' ? t('reconnect') : c.t === 'RECALL' ? t('recall') : c.t);
  return (
    <div className="alerts" data-testid="alerts">
      {alerts.map((a) => {
        const d = snap.drones.find((x) => x.id === a.droneId);
        const fresh = snap.tick - a.createdAt < 8;
        return (
          <div key={a.id} className={`alert ${fresh ? 'glitchy' : ''}`} role="alert">
            <div className="h">
              <span>⚠</span>
              <span>{a.droneId}</span>
              <span>{stateLabel(lang, a.fault)}</span>
              {a.autoAt >= 0 && <span className="muted" style={{ marginLeft: 'auto', fontSize: '0.875rem' }}>{t('auto')} {Math.max(0, Math.ceil((a.autoAt - snap.tick) / 10))}s</span>}
            </div>
            <div className="acts">
              {a.suggestion && (
                <button className="btn sm amber" onClick={() => a.suggestion && cmd(a.suggestion)}>
                  {t('suggestion')}: {label(a.suggestion)}
                </button>
              )}
              {d && d.state !== 'FAULT' && d.state !== 'IDLE' && d.state !== 'CHARGING' && a.suggestion?.t !== 'RECALL' && (
                <button className="btn sm" onClick={() => cmd({ t: 'RECALL', droneId: d.id })}>{t('recall')}</button>
              )}
              {d && (
                <button className="btn sm" onClick={() => { useStore.getState().set({ selected: { kind: 'drone', id: d.id } }); getRenderer()?.focus(d.pos); }}>
                  {t('focus')}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
