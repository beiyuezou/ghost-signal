import { getLevel } from '../../config/levels';
import { keyLabel } from '../../config/settings';
import { useStore, useT } from '../../state/store';
import { cmd, gameClock, realTime } from '../actions';
import { getCtrl } from '../../game/session';
import { useState } from 'react';
import { EnvButton, EnvPanel } from './EnvPanel';
import { objectiveProgress } from '../../sim/step';
import { releaseAllKeys } from '../pilotKeys';

export function TopBar() {
  const t = useT();
  const snap = useStore((s) => s.snap);
  const paused = useStore((s) => s.paused);
  const speed = useStore((s) => s.speed);
  const keys = useStore((s) => s.settings.keys);
  const replay = useStore((s) => s.replayMode);
  const lang = useStore((s) => s.settings.lang);
  const set = useStore((s) => s.set);
  const [envOpen, setEnvOpen] = useState(false);
  if (!snap) return null;
  const cfg = getLevel(snap.levelId);
  const left = cfg.durationTicks > 0 ? cfg.durationTicks - snap.tick : 0;
  const pct = cfg.durationTicks > 0 ? Math.min(100, (snap.tick / cfg.durationTicks) * 100) : 0;
  const finished = snap.status !== 'running';
  return (
    <div className="panel topbar gs-top" data-testid="topbar">
      <div className="brand">
        GHOST SIGNAL <small>{t('drillNotice')}</small>
      </div>
      <div className="cell">
        <span className="k">{cfg.name[lang]}</span>
        <span className="v" data-testid="clock">{gameClock(snap.tick, cfg)}</span>
        {cfg.durationTicks > 0 && (
          <div className="dawnbar" aria-hidden>
            <i style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      {cfg.durationTicks > 0 && (
        <div className="cell">
          <span className="k">{t('dawn')}</span>
          <span className="v amber">{realTime(left)}</span>
        </div>
      )}
      <div className="cell">
        <span className="k">{t('score')}</span>
        <span className="v" data-testid="score">{snap.score.total}</span>
      </div>
      <div className="cell">
        <span className="k">{t('rescued')}</span>
        <span className="v" data-testid="rescued">
          {snap.score.rescued}
          <span className="muted" style={{ fontSize: '1.1rem' }}>/{snap.score.totalVictims}</span>
        </span>
      </div>
      <div className="cell">
        <span className="k">{t('lost')}</span>
        <span className="v red">{snap.score.lost}</span>
      </div>
      {cfg.objective && (
        <div className="cell objective" data-testid="objective">
          <span className="k">
            {t('objective')} · {t(`obj_${cfg.objective.kind}` as 'obj_VERIFY')}
          </span>
          <span className="v">
            {Math.min(cfg.objective.count, objectiveProgress(snap))}
            <span className="muted" style={{ fontSize: '1.1rem' }}>/{cfg.objective.count}</span>
          </span>
        </div>
      )}
      <div className="grow" />
      {!replay && !finished && (
        <>
          <div className="ctrl" role="group" aria-label={t('speed')}>
            <button className={`btn sm ${paused ? 'on' : ''}`} onClick={() => set({ paused: !paused })} title={`${t('pause')} [${keyLabel(keys.pause)}]`} data-testid="pause-btn">
              {paused ? '▶' : '||'}
            </button>
            {([1, 2, 4] as const).map((v) => (
              <button key={v} className={`btn sm ${speed === v && !paused ? 'on' : ''}`} onClick={() => set({ speed: v, paused: false })} data-testid={`speed-${v}`}>
                {v}×
              </button>
            ))}
          </div>
          <div className="ctrl">
            <span className="muted" style={{ fontSize: '0.875rem' }}>{t('mode')}</span>
            <button className={`btn sm ${snap.mode === 'AUTO' ? 'on' : ''}`} onClick={() => snap.mode !== 'AUTO' && cmd({ t: 'SET_MODE', mode: 'AUTO' })} data-testid="mode-auto">
              {t('auto')}
            </button>
            <button className={`btn sm ${snap.mode === 'MANUAL' ? 'on amber' : ''}`} onClick={() => snap.mode !== 'MANUAL' && cmd({ t: 'SET_MODE', mode: 'MANUAL' })} data-testid="mode-manual">
              {t('manual')}
            </button>
          </div>
        </>
      )}
      {!replay && !finished && (
        <div className="ctrl">
          <button
            className={`btn sm ${snap.pilot.target ? 'on' : ''}`}
            onClick={() => {
              if (snap.pilot.target) {
                releaseAllKeys();
                cmd({ t: 'PILOT_RELEASE' });
              } else set({ pickerOpen: !useStore.getState().pickerOpen });
            }}
            title={`${t('pilotBtn')} [${keyLabel(keys.pilot)}]`}
            data-testid="pilot-btn"
          >
            {snap.pilot.target ? t('pilotRelease') : t('pilotBtn')} <span className="kbd">{keyLabel(keys.pilot)}</span>
          </button>
        </div>
      )}
      <div className="ctrl" style={{ position: 'relative' }}>
        <EnvButton open={envOpen} onToggle={() => setEnvOpen(!envOpen)} />
        {envOpen && <EnvPanel onClose={() => setEnvOpen(false)} />}
      </div>
      <div className="ctrl">
        <button className="btn sm" onClick={() => set({ modal: 'help' })} title={t('help')}>
          ?
        </button>
        <button
          className="btn sm"
          data-testid="menu-btn"
          onClick={() => {
            if (replay || finished) {
              getCtrl()?.setReplayPlaying(false);
              set({ screen: 'menu' });
            } else set({ pauseMenu: true, paused: true });
          }}
        >
          ≡
        </button>
      </div>
    </div>
  );
}
