import { useStore, useT } from '../../state/store';
import { launch } from '../actions';

export function PauseMenu() {
  const t = useT();
  const set = useStore((s) => s.set);
  const launchInfo = useStore((s) => s.launch);
  return (
    <div className="modal-back" data-testid="pause-menu">
      <div className="panel modal" style={{ width: 'min(26rem, 92vw)' }}>
        <div className="panel-h">
          <span className="code">‖</span> {t('pause')}
        </div>
        <div className="body" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          <button className="btn big" onClick={() => set({ pauseMenu: false, paused: false })} data-testid="resume" autoFocus>
            {t('resume')}
          </button>
          <button className="btn" onClick={() => set({ modal: 'settings' })}>{t('settings')}</button>
          <button className="btn" onClick={() => set({ modal: 'help' })}>{t('help')}</button>
          {launchInfo && (
            <button className="btn amber" onClick={() => { set({ pauseMenu: false }); launch(launchInfo.levelId, launchInfo.seed); }}>
              {t('restart')}
            </button>
          )}
          <button className="btn red" onClick={() => set({ pauseMenu: false, screen: 'menu' })} data-testid="to-menu">{t('mainMenu')}</button>
          <p className="muted" style={{ fontSize: '0.875rem', margin: 0 }}>{t('paused')}</p>
        </div>
      </div>
    </div>
  );
}
