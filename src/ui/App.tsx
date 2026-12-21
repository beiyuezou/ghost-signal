import { useEffect } from 'react';
import { loadAll } from '../persistence/db';
import { setVolumes } from '../audio/synth';
import { useStore } from '../state/store';
import { CrashScreen, ErrorBoundary } from './ErrorBoundary';
import { GameView } from './GameView';
import { MainMenu } from './menus/MainMenu';
import { Photosensitivity } from './menus/Fallbacks';
import { HelpModal, ReplaysModal } from './menus/Modals';
import { SettingsModal } from './menus/SettingsModal';
import { unmountGame } from '../game/session';

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>
      ))}
    </div>
  );
}

function Screens() {
  const screen = useStore((s) => s.screen);
  const modal = useStore((s) => s.modal);
  const fatal = useStore((s) => s.fatal);
  const t = useStore((s) => s.t);
  useEffect(() => {
    if (screen === 'menu') unmountGame();
  }, [screen]);
  if (fatal) return <CrashScreen message={fatal} onRecover={() => undefined} />;
  return (
    <>
      {screen === 'boot' && (
        <div className="screen">
          <div className="screen-bg" />
          <div className="loader">
            GHOST SIGNAL<span className="blink">_</span>
            <div className="muted" style={{ fontSize: '1rem' }}>{t('loading')}</div>
          </div>
        </div>
      )}
      {screen === 'warning' && <Photosensitivity />}
      {screen === 'menu' && <MainMenu />}
      {(screen === 'game' || screen === 'results') && <GameView />}
      {modal === 'settings' && <SettingsModal />}
      {modal === 'replays' && <ReplaysModal />}
      {modal === 'help' && <HelpModal />}
    </>
  );
}

export function App() {
  const settings = useStore((s) => s.settings);
  useEffect(() => {
    let alive = true;
    void loadAll().then(({ progress, settings: st, notice }) => {
      if (!alive) return;
      const s = useStore.getState();
      s.set({ progress, settings: st, screen: progress.warningAck ? 'menu' : 'warning' });
      if (notice) s.toast(s.t(notice as 'saveReset'), notice === 'saveReset' ? 'warn' : 'ok');
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    document.documentElement.style.setProperty('--ui-scale', String(settings.uiScale));
    document.documentElement.lang = settings.lang === 'zh' ? 'zh-CN' : 'en';
    document.body.classList.toggle('reduce-flash', settings.reduceFlashing);
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.quality = settings.quality;
    setVolumes(settings.musicVolume, settings.sfxVolume, settings.voiceVolume);
  }, [settings]);
  return (
    <ErrorBoundary>
      <Screens />
      <Toasts />
      {settings.crtOverlay && <div className={`crt-overlay ${settings.reduceFlashing ? '' : 'flicker'}`} aria-hidden />}
    </ErrorBoundary>
  );
}
