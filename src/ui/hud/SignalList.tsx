import { useState, type DragEvent } from 'react';
import { stateLabel } from '../../i18n';
import { formatReasons } from '../../sim/reasons';
import { validateCommand } from '../../sim/commands';
import type { Command, Mission, SosSignal, WorldState } from '../../sim/types';
import { getCtrl, getRenderer } from '../../game/session';
import { useStore, useT } from '../../state/store';
import { cmd, missionFor } from '../actions';
import { goalFor } from '../../sim/crew/goals';

const GLYPH: Record<string, string> = { DETECTED: '?', CONFIRMED: '✚', GHOST: '◌', RESOLVED: '✓', EXPIRED: '×' };
export const DRAG_MIME = 'application/x-ghost-drone';

function dropCommand(snap: WorldState, droneId: string, sig: SosSignal, mission?: Mission): Command | null {
  const d = snap.drones.find((x) => x.id === droneId);
  if (!d) return null;
  if (mission) return { t: 'REASSIGN', droneId, missionId: mission.id };
  return { t: 'DISPATCH', droneId, signalId: sig.id, type: missionFor(d, sig) };
}

export function SignalList() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const lang = useStore((s) => s.settings.lang);
  const selected = useStore((s) => s.selected);
  const set = useStore((s) => s.set);
  const thermal = useStore((s) => s.thermal.active);
  const [over, setOver] = useState<{ id: string; reason: string | null } | null>(null);
  if (!snap) return null;
  const visible = snap.signals.filter((s) => s.firstSeen >= 0);
  const active = visible
    .filter((s) => s.state === 'DETECTED' || s.state === 'CONFIRMED')
    .sort((a, b) => (b.priority?.score ?? 0) - (a.priority?.score ?? 0) || a.firstSeen - b.firstSeen);
  const done = visible.filter((s) => s.state !== 'DETECTED' && s.state !== 'CONFIRMED').slice(-6).reverse();
  const live = !useStore.getState().replayMode && snap.status === 'running';

  const onDragOver = (e: DragEvent, sig: SosSignal, m?: Mission) => {
    if (!live || !e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    const droneId = (window as unknown as { __dragDrone?: string }).__dragDrone ?? '';
    const c = dropCommand(snap, droneId, sig, m);
    const reason = c ? validateCommand(snap, c) : '—';
    const key = m ? m.id : sig.id;
    if (over?.id !== key || over.reason !== reason) setOver({ id: key, reason });
    e.dataTransfer.dropEffect = reason ? 'none' : 'move';
  };
  const onDrop = (e: DragEvent, sig: SosSignal, m?: Mission) => {
    e.preventDefault();
    setOver(null);
    const droneId = e.dataTransfer.getData(DRAG_MIME);
    const c = dropCommand(snap, droneId, sig, m);
    if (c) cmd(c);
  };

  return (
    <div className="panel siglist" data-testid="signal-list">
      <div className="panel-h">
        <span className="code">§01</span> {t('signals')}
        <span className="sp" />
        <span className="muted" style={{ fontSize: '1rem' }}>{active.length}</span>
      </div>
      <div className="items scroll">
        {active.length === 0 && <div className="empty">{t('noSignals')}<span className="blink">_</span></div>}
        {[...active, ...done].map((sig) => {
          const missions = snap.missions.filter((m) => m.targetSignalId === sig.id && (m.status === 'ACTIVE' || m.status === 'PROPOSED'));
          const isActive = sig.state === 'DETECTED' || sig.state === 'CONFIRMED';
          const sel = selected?.kind === 'signal' && selected.id === sig.id;
          const vit = Math.round(sig.vitalityEstimate);
          const drop = over?.id === sig.id;
          return (
            <div
              key={sig.id}
              className={`sig ${sel ? 'sel' : ''} ${drop ? 'drop' : ''} ${sig.suspectedGhost ? 'suspect' : ''}`}
              data-state={sig.state}
              data-testid={`signal-${sig.id}`}
              style={{ opacity: isActive ? 1 : 0.55 }}
              title={drop && over?.reason ? over.reason : undefined}
              onClick={() => {
                set({ selected: { kind: 'signal', id: sig.id } });
                getRenderer()?.focus(sig.pos);
              }}
              onDragOver={(e) => onDragOver(e, sig)}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => onDrop(e, sig)}
            >
              <div className="row">
                <span className="glyph" aria-label={stateLabel(lang, sig.state)}>
                  <span>{GLYPH[sig.state]}</span>
                </span>
                <span className="id">{sig.id}</span>
                <span className="muted" style={{ fontSize: '0.875rem' }}>
                  {sig.suspectedGhost && sig.state === 'DETECTED' ? (lang === 'zh' ? '疑似幽灵' : 'suspect') : stateLabel(lang, sig.state)}
                </span>
                {isActive && <span className={`pr ${sig.priority?.lockedByPlayer ? 'lock' : ''}`}>{sig.priority?.score ?? '—'}</span>}
              </div>
              {isActive && (
                <>
                  <div className="meta">
                    {t('people')} ~{sig.peopleEstimate} · {t('credibility')} {Math.round(sig.credibility * 100)}% · ±{sig.errorRadius}m
                  </div>
                  {sig.priority && <div className="reasons">{formatReasons(sig.priority.reasons, lang)}</div>}
                  <div className="bar" title={`${t('vitality')} ${vit}`}>
                    <i className={vit < 30 ? 'low' : vit < 60 ? 'mid' : ''} style={{ width: `${vit}%` }} />
                  </div>
                  {drop && over?.reason && <div className="red" style={{ fontSize: '0.875rem', marginTop: '0.2rem' }}>× {over.reason}</div>}
                  {missions.length === 0 && sig.errorRadius <= 15 && !goalFor(snap, sig, 'EXTRACT') && (
                    <div className="red" style={{ fontSize: '0.875rem', marginTop: '0.2rem' }}>⚠ {lang === 'zh' ? '目标位于禁飞区（火场/坍塌），暂不可吊运' : 'Target inside a no-fly zone — extraction blocked'}</div>
                  )}
                  {missions.length > 0 && (
                    <div className="missions">
                      {missions.map((m) => (
                        <div
                          key={m.id}
                          className={`mchip ${m.status}`}
                          data-testid={`mission-${m.id}`}
                          onDragOver={(e) => {
                            e.stopPropagation();
                            onDragOver(e, sig, m);
                          }}
                          onDrop={(e) => {
                            e.stopPropagation();
                            onDrop(e, sig, m);
                          }}
                        >
                          <span>{m.status === 'PROPOSED' ? '◇' : '◆'}</span>
                          <span>{stateLabel(lang, m.type)}</span>
                          <span className="muted">{m.droneId}</span>
                          <span className="muted">{stateLabel(lang, m.status)}</span>
                          {live && (
                            <span className="x" title={t('cancel')} onClick={(e) => { e.stopPropagation(); cmd({ t: 'CANCEL_MISSION', missionId: m.id }); }}>
                              ×
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {sel && live && (
                    <div className="acts" onClick={(e) => e.stopPropagation()}>
                      <button className="btn sm" onClick={() => cmd({ t: 'SET_PRIORITY', signalId: sig.id, score: Math.min(100, (sig.priority?.score ?? 0) + 10) })}>▲ {t('priority')}</button>
                      <button className="btn sm" onClick={() => cmd({ t: 'SET_PRIORITY', signalId: sig.id, score: Math.max(0, (sig.priority?.score ?? 0) - 10) })}>▼</button>
                      {sig.priority?.lockedByPlayer && <button className="btn sm" onClick={() => cmd({ t: 'UNLOCK_PRIORITY', signalId: sig.id })}>{t('unlock')}</button>}
                      {sig.state === 'DETECTED' && (
                        <button className="btn sm ghost" onClick={() => cmd({ t: 'MARK_GHOST', signalId: sig.id })}>
                          {sig.suspectedGhost ? t('unmarkGhost') : t('markGhost')}
                        </button>
                      )}
                      {sig.state === 'DETECTED' && (
                        <button
                          className="btn sm amber"
                          data-testid="scan-btn"
                          onClick={() => {
                            const c = getCtrl();
                            if (!c) return;
                            if (!thermal) c.toggleSensor('thermal');
                            getRenderer()?.focus(sig.pos);
                            if (useStore.getState().thermal.active) cmd({ t: 'THERMAL_SCAN', pos: { x: sig.pos.x, y: 0, z: sig.pos.z } });
                          }}
                        >
                          {t('scan')}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
