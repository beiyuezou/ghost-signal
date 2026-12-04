import { stateLabel } from '../../i18n';
import { formatReasons } from '../../sim/reasons';
import { useStore, useT } from '../../state/store';

/** Details of the clicked entity (R7.2). */
export function Inspector() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const sel = useStore((s) => s.selected);
  const lang = useStore((s) => s.settings.lang);
  const set = useStore((s) => s.set);
  if (!snap || !sel) return null;
  if (sel.kind === 'drone') {
    const d = snap.drones.find((x) => x.id === sel.id);
    if (!d) return null;
    const m = d.missionId ? snap.missions.find((x) => x.id === d.missionId) : undefined;
    return (
      <div className="panel inspector" data-testid="inspector">
        <div className="panel-h">
          <span className="code">◎</span> {d.id} <span className="muted" style={{ fontSize: '1rem' }}>{stateLabel(lang, d.kind)}</span>
          <span className="sp" />
          <button className="btn sm" onClick={() => set({ selected: null })} aria-label={t('close')}>×</button>
        </div>
        <div className="body">
          <span className="k">{t('state')}</span><span>{stateLabel(lang, d.state)}{d.fault ? ` · ⚠ ${stateLabel(lang, d.fault.kind)}` : ''}</span>
          <span className="k">{t('battery')}</span><span>{Math.max(0, d.battery).toFixed(1)}%</span>
          <span className="k">ALT</span><span>{d.pos.y.toFixed(0)} m · {d.speed} m/s</span>
          <span className="k">{t('mission')}</span><span>{m ? `${stateLabel(lang, m.type)} → ${m.targetSignalId}` : t('none')}</span>
          {m && <><span className="k">CREW</span><span style={{ fontSize: '0.875rem' }}>{formatReasons(m.reasons, lang)}</span></>}
          <span className="k">ODO</span><span>{(d.distance / 1000).toFixed(2)} km</span>
        </div>
      </div>
    );
  }
  const s = snap.signals.find((x) => x.id === sel.id);
  if (!s) return null;
  return (
    <div className="panel inspector" data-testid="inspector">
      <div className="panel-h">
        <span className="code">◎</span> {s.id} <span className="muted" style={{ fontSize: '1rem' }}>{stateLabel(lang, s.state)}</span>
        <span className="sp" />
        <button className="btn sm" onClick={() => set({ selected: null })} aria-label={t('close')}>×</button>
      </div>
      <div className="body">
        <span className="k">{t('priority')}</span><span>{s.priority?.score ?? '—'}{s.priority?.lockedByPlayer ? ' 🔒' : ''}</span>
        <span className="k">{t('people')}</span><span>~{s.peopleEstimate}</span>
        <span className="k">{t('vitality')}</span><span>{Math.round(s.vitalityEstimate)}</span>
        <span className="k">{t('credibility')}</span><span>{Math.round(s.credibility * 100)}%</span>
        <span className="k">{t('error')}</span><span>±{s.errorRadius} m · {Math.round(s.strength * 100)}% SIG</span>
        {s.priority && <><span className="k">TRIAGE</span><span style={{ fontSize: '0.875rem' }}>{formatReasons(s.priority.reasons, lang)}</span></>}
      </div>
    </div>
  );
}
