import { stateLabel } from '../../i18n';
import { canReconnect } from '../../sim/drones/faults';
import { getRenderer } from '../../game/session';
import { KIND_COLOR, KIND_GLYPH } from '../../render/util';
import { useStore, useT } from '../../state/store';
import { cmd } from '../actions';
import { DRAG_MIME } from './SignalList';

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

export function FleetPanel() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const selected = useStore((s) => s.selected);
  const following = useStore((s) => s.following);
  const set = useStore((s) => s.set);
  if (!snap) return null;
  const live = !useStore.getState().replayMode && snap.status === 'running';
  return (
    <div className="panel fleet" data-testid="fleet">
      <div className="panel-h">
        <span className="code">§03</span> {t('fleet')}
      </div>
      <div className="items scroll">
        {snap.drones.map((d) => {
          const m = d.missionId ? snap.missions.find((x) => x.id === d.missionId) : undefined;
          const sel = selected?.kind === 'drone' && selected.id === d.id;
          const bat = Math.max(0, Math.round(d.battery));
          const lost = d.state === 'LOST';
          return (
            <div
              key={d.id}
              className={`drone ${sel ? 'sel' : ''} ${d.fault ? 'fault' : ''} ${lost ? 'lost' : ''}`}
              style={{ ['--c' as string]: hex(KIND_COLOR[d.kind] ?? 0xffffff) }}
              data-kind={d.kind}
              data-testid={`drone-${d.id}`}
              draggable={live && !lost}
              onDragStart={(e) => {
                e.dataTransfer.setData(DRAG_MIME, d.id);
                e.dataTransfer.effectAllowed = 'move';
                (window as unknown as { __dragDrone?: string }).__dragDrone = d.id;
              }}
              onDragEnd={() => {
                (window as unknown as { __dragDrone?: string }).__dragDrone = undefined;
              }}
              onClick={() => {
                set({ selected: { kind: 'drone', id: d.id } });
                getRenderer()?.focus(d.pos);
              }}
            >
              <div className="row">
                <span className="g" aria-label={stateLabel(lang, d.kind)}>{KIND_GLYPH[d.kind]}</span>
                <span className="id">{d.id}</span>
                <span className="muted" style={{ fontSize: '0.875rem' }}>{stateLabel(lang, d.kind)}</span>
                <span className="st">{d.fault ? <span className="amber">⚠ {stateLabel(lang, d.fault.kind)}</span> : stateLabel(lang, d.state)}</span>
              </div>
              <div className="bat" title={`${t('battery')} ${bat}%`}>
                <i className={bat < 25 ? 'low' : bat < 50 ? 'mid' : ''} style={{ width: `${bat}%` }} />
              </div>
              <div className="sub">
                <span>{bat}%</span>
                {m && (
                  <span>
                    {stateLabel(lang, m.type)} → {m.targetSignalId}
                  </span>
                )}
                {d.holding && <span className="amber">{stateLabel(lang, 'PATH_BLOCKED')}</span>}
              </div>
              {sel && live && !lost && (
                <div className="acts" onClick={(e) => e.stopPropagation()}>
                  <button className={`btn sm ${following === d.id ? 'on' : ''}`} onClick={() => set({ following: following === d.id ? null : d.id })}>
                    {following === d.id ? t('unfollow') : t('follow')}
                  </button>
                  {d.state !== 'IDLE' && d.state !== 'CHARGING' && d.state !== 'FAULT' && (
                    <button className="btn sm amber" onClick={() => cmd({ t: 'RECALL', droneId: d.id })}>{t('recall')}</button>
                  )}
                  {canReconnect(d) && (
                    <button className="btn sm" onClick={() => cmd({ t: 'RECONNECT', droneId: d.id })}>{t('reconnect')}</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="muted" style={{ fontSize: '0.875rem', padding: '0.3rem 0.6rem' }}>{t('dragHint')}</div>
    </div>
  );
}
