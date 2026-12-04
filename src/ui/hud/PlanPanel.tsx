import { keyLabel } from '../../config/settings';
import { stateLabel } from '../../i18n';
import { AUTO_DELAY } from '../../sim/crew/dispatcher';
import { formatReasons } from '../../sim/reasons';
import { useStore, useT } from '../../state/store';
import { cmd } from '../actions';

/** "待确认方案" — CREW proposals; auto mode executes after 3 s (R5.4). */
export function PlanPanel() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const key = useStore((s) => s.settings.keys.acceptPlan);
  const replay = useStore((s) => s.replayMode);
  if (!snap || replay || snap.status !== 'running') return null;
  const proposed = snap.missions.filter((m) => m.status === 'PROPOSED');
  if (proposed.length === 0) return null;
  const auto = snap.mode === 'AUTO';
  const oldest = Math.min(...proposed.map((m) => m.proposedAt));
  const left = Math.max(0, AUTO_DELAY - (snap.tick - oldest));
  return (
    <div className="panel plan" data-testid="plan-panel">
      <div className="panel-h">
        <span className="code">§02</span> {t('planTitle')}
        <span className="sp" />
        <span className="amber" style={{ fontSize: '1.1rem' }}>{proposed.length}</span>
      </div>
      <div className="items scroll">
        {proposed.map((m) => (
          <div className="pi" key={m.id}>
            <b>{m.droneId}</b>
            <span>→ {stateLabel(lang, m.type)} {m.targetSignalId}</span>
            <span className="r" title={formatReasons(m.reasons, lang)}>{formatReasons(m.reasons.slice(2), lang)}</span>
            <button className="btn sm" title={t('cancel')} onClick={() => cmd({ t: 'CANCEL_MISSION', missionId: m.id })}>×</button>
          </div>
        ))}
      </div>
      <div className="foot">
        {auto ? (
          <>
            <span className="muted" style={{ fontSize: '0.875rem' }}>{t('autoExec')} {(left / 10).toFixed(1)}s</span>
            <div className="cd"><i style={{ width: `${(left / AUTO_DELAY) * 100}%` }} /></div>
          </>
        ) : (
          <span className="amber" style={{ flex: 1, fontSize: '0.875rem' }}>{t('manual')}</span>
        )}
        <button className="btn amber" data-testid="accept-plan" onClick={() => cmd({ t: 'ACCEPT_PLAN' })}>
          {t('accept')} <span className="kbd">{keyLabel(key)}</span>
        </button>
      </div>
    </div>
  );
}
