import { useEffect, useRef } from 'react';
import { mountGame, unmountGame } from '../game/session';
import { fairVariant } from '../game/fairnessClient';
import { useStore, useT } from '../state/store';
import { AlertBar } from './hud/AlertBar';
import { FleetPanel } from './hud/FleetPanel';
import { Inspector } from './hud/Inspector';
import { PlanPanel } from './hud/PlanPanel';
import { SensorBar } from './hud/SensorBar';
import { SignalList } from './hud/SignalList';
import { TopBar } from './hud/TopBar';
import { Radar } from './radar/Radar';
import { BlackBox } from './blackbox/BlackBox';
import { Tutorial } from './tutorial/Tutorial';
import { useHotkeys } from './hotkeys';
import { PauseMenu } from './menus/PauseMenu';
import { Results } from './menus/Results';
import { getLevel } from '../config/levels';
import { usePilotKeys } from './pilotKeys';
import { PilotHud } from './pilot/PilotHud';
import { AbortOverlay, VehiclePicker } from './pilot/VehiclePicker';

/** `?hud=0`: clean frames for screenshots and recordings (the scene keeps running). */
const HUD_HIDDEN = typeof location !== 'undefined' && new URLSearchParams(location.search).get('hud') === '0';

export function GameView() {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const launchInfo = useStore((s) => s.launch);
  const screen = useStore((s) => s.screen);
  const snap = useStore((s) => s.snap);
  const paused = useStore((s) => s.paused);
  const pauseMenu = useStore((s) => s.pauseMenu);
  const viewTick = useStore((s) => s.viewTick);
  const replayMode = useStore((s) => s.replayMode);
  const replayProgress = useStore((s) => s.replayProgress);
  const thermal = useStore((s) => s.thermal.active);
  const perfHint = useStore((s) => s.perfHint);
  const quality = useStore((s) => s.settings.quality);
  const updateSettings = useStore((s) => s.updateSettings);
  const set = useStore((s) => s.set);
  const loading = useStore((s) => s.loading);
  const pickerOpen = useStore((s) => s.pickerOpen);
  const aborted = useStore((s) => s.aborted);
  const piloting = useStore((s) => !!s.snap?.pilot.target);
  const showResults = screen === 'results';
  useHotkeys(!showResults);
  usePilotKeys(!showResults);
  // more road in view while driving: fold the black box away, bring it back afterwards
  useEffect(() => {
    if (!piloting) return;
    const was = useStore.getState().blackBoxOpen;
    set({ blackBoxOpen: false });
    return () => set({ blackBoxOpen: was });
  }, [piloting, set]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !launchInfo) return;
    let alive = true;
    set({ snap: null, loading: true });
    // R1.5: pick the fair city variant first (worker); imported replays carry their own variant
    const pending = launchInfo.replay ? Promise.resolve(launchInfo.replay.variant) : fairVariant(launchInfo.levelId, launchInfo.seed);
    void pending.then((variant) => {
      if (!alive) return;
      set({ loading: false });
      mountGame(el, launchInfo.levelId, launchInfo.seed, launchInfo.replay ?? undefined, variant);
    });
    return () => {
      alive = false;
      unmountGame();
    };
  }, [launchInfo, set]);

  const tutorial = launchInfo ? getLevel(launchInfo.levelId).tutorial : false;
  const finished = snap ? snap.status !== 'running' : false;
  return (
    <div className={HUD_HIDDEN ? 'gs-game nohud' : 'gs-game'} data-testid="game">
      <div ref={ref} style={{ position: 'absolute', inset: 0 }} />
      {loading && !snap && (
        <div className="screen" data-testid="loading">
          <div className="screen-bg" />
          <div className="loader">
            GHOST SIGNAL<span className="blink">_</span>
            <div className="muted" style={{ fontSize: '1rem' }}>{t('loading')}</div>
            <div className="muted" style={{ fontSize: '0.875rem' }}>{t('fairCheck')}</div>
          </div>
        </div>
      )}
      {snap && !showResults && (
        <div className="gs-hud">
          <TopBar />
          <div className="gs-left">
            <SignalList />
          </div>
          <div className={piloting && !replayMode ? 'gs-center piloting' : 'gs-center'}>
            <PlanPanel />
            <AlertBar />
            {!(piloting && !replayMode) && <Inspector />}
            {!replayMode && !finished && <SensorBar />}
            {piloting && !replayMode && !finished && <PilotHud />}
            {pickerOpen && !replayMode && !finished && <VehiclePicker />}
            {thermal && <div className="hint">{t('thermalHint')}</div>}
            {paused && !pauseMenu && !aborted && !replayMode && !finished && viewTick === null && <div className="paused-tag">{t('paused')}</div>}
            {(viewTick !== null || replayMode) && <div className="replay-tag">◉ {t('replayView')}</div>}
            {replayProgress !== null && (
              <div className="paused-tag" style={{ color: 'var(--ghost)' }}>
                {t('replayLoading')} {Math.round(replayProgress * 100)}%
              </div>
            )}
          </div>
          <div className="gs-right">
            <Radar />
            <FleetPanel />
          </div>
          <div className="gs-bottom">
            <BlackBox />
          </div>
          {finished && !replayMode && (
            <div style={{ position: 'absolute', right: '22rem', bottom: '15.5rem', pointerEvents: 'auto' }}>
              <button className="btn amber" onClick={() => set({ screen: 'results' })} data-testid="show-results">{t('results')}</button>
            </div>
          )}
          {replayMode && replayProgress === null && (
            <div style={{ position: 'absolute', right: '22rem', bottom: '15.5rem', pointerEvents: 'auto', display: 'flex', gap: '0.5rem' }}>
              <button className="btn amber" onClick={() => set({ screen: 'results' })} data-testid="show-results">{t('results')}</button>
            </div>
          )}
        </div>
      )}
      {tutorial && !showResults && <Tutorial />}
      {perfHint && !showResults && (
        <div className="panel" style={{ position: 'absolute', left: '50%', bottom: '22rem', transform: 'translateX(-50%)', padding: '0.5rem 0.8rem', display: 'flex', gap: '0.6rem', alignItems: 'center', zIndex: 20 }}>
          <span className="amber">⚠ {t('perfHint')}</span>
          <button className="btn sm amber" onClick={() => { updateSettings({ quality: quality === 'high' ? 'medium' : 'low' }); set({ perfHint: false }); }}>{t('lowerQuality')}</button>
          <button className="btn sm" onClick={() => { updateSettings({ autoQuality: false }); set({ perfHint: false }); }}>{t('dismiss')}</button>
        </div>
      )}
      {aborted && !showResults && !finished && <AbortOverlay />}
      {pauseMenu && <PauseMenu />}
      {showResults && <Results />}
    </div>
  );
}
