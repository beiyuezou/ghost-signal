import { useRef, useState } from 'react';
import { LEVELS } from '../../config/levels';
import { ensureAudio } from '../../game/session';
import { deserializeReplay } from '../../sim/blackbox/serialize';
import { useStore, useT } from '../../state/store';
import { launch, randomSeed } from '../actions';

export function MainMenu() {
  const t = useT();
  const progress = useStore((s) => s.progress);
  const lang = useStore((s) => s.settings.lang);
  const reduce = useStore((s) => s.settings.reduceFlashing);
  const set = useStore((s) => s.set);
  const toast = useStore((s) => s.toast);
  const [seeds, setSeeds] = useState<Record<string, string>>({});
  const file = useRef<HTMLInputElement>(null);

  const go = (id: string, def: number) => {
    ensureAudio();
    const raw = seeds[id];
    const seed = raw && /^\d+$/.test(raw) ? Number(raw) >>> 0 : def;
    launch(id, seed);
  };

  const onImport = async (f: File | undefined) => {
    if (!f) return;
    try {
      const r = deserializeReplay(await f.text());
      if (!LEVELS.some((l) => l.id === r.levelId)) throw new Error('level');
      ensureAudio();
      launch(r.levelId, r.seed, r);
    } catch {
      toast(t('replayInvalid'), 'danger');
    }
  };

  const levels = LEVELS.filter((l) => !l.tutorial);
  return (
    <div className="screen" data-testid="main-menu">
      <div className="screen-bg" />
      <div className="menu">
        <h1 className={`logo ${reduce ? '' : 'glitch'}`}>GHOST&nbsp;SIGNAL</h1>
        <p className="subtitle">{t('subtitle')}</p>
        <div className="drill-banner">⚠ {t('drillNoticeLong')}</div>
        <div className="menu-grid">
          <div className="menu-col">
            {levels.map((l) => {
              const unlocked = progress.unlocked.includes(l.id) || l.unlockRequires === null;
              const best = progress.best[l.id];
              return (
                <div key={l.id} className={`panel level-card ${unlocked ? '' : 'locked'}`} data-testid={`level-${l.id}`}>
                  <div className="row">
                    <span className="display muted" style={{ fontSize: '1.3rem' }}>{l.endless ? '∞' : `0${l.order}`}</span>
                    <span className="t">{l.name[lang]}</span>
                    {best && (
                      <span className="stars" title={`${t('best')} ${best.score}`}>
                        {'★'.repeat(best.stars)}
                        <span className="muted">{'☆'.repeat(3 - best.stars)}</span>
                      </span>
                    )}
                  </div>
                  <div className="b">{l.brief[lang]}</div>
                  <div className="row">
                    {unlocked ? (
                      <>
                        <button className="btn amber" onClick={() => go(l.id, l.defaultSeed)} data-testid={`start-${l.id}`}>
                          {t('start')} ▸
                        </button>
                        <label className="muted" style={{ fontSize: '0.875rem' }}>
                          {t('seed')}{' '}
                          <input
                            type="text"
                            inputMode="numeric"
                            value={seeds[l.id] ?? String(l.defaultSeed)}
                            onChange={(e) => setSeeds({ ...seeds, [l.id]: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                            style={{ width: '7rem', background: '#020', color: 'inherit', border: '1px solid rgba(57,255,106,0.4)', font: 'inherit', padding: '0.1rem 0.3rem' }}
                            aria-label={`${l.name[lang]} ${t('seed')}`}
                          />
                        </label>
                        <button className="btn sm" onClick={() => setSeeds({ ...seeds, [l.id]: String(randomSeed()) })} title={t('randomSeed')}>⟳</button>
                        {best && <span className="muted" style={{ fontSize: '0.875rem' }}>{t('best')} {best.score}</span>}
                      </>
                    ) : (
                      <span className="muted">🔒 {t('locked')} · {t('unlockHint')}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="menu-col">
            <button className="btn menu-btn" onClick={() => go('tutorial', LEVELS[0]?.defaultSeed ?? 1)} data-testid="start-tutorial">
              <span className="n">00</span> {progress.tutorialDone ? t('tutorialReplay') : t('tutorial')}
            </button>
            <button className="btn menu-btn" onClick={() => set({ modal: 'replays' })} data-testid="open-replays">
              <span className="n">◉</span> {t('replays')}
            </button>
            <button className="btn menu-btn" onClick={() => file.current?.click()} data-testid="import-replay">
              <span className="n">⇪</span> {t('importReplay')}
            </button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onImport(e.target.files?.[0])} data-testid="import-file" />
            <button className="btn menu-btn" onClick={() => set({ modal: 'settings' })} data-testid="open-settings">
              <span className="n">⚙</span> {t('settings')}
            </button>
            <button className="btn menu-btn" onClick={() => set({ modal: 'help' })}>
              <span className="n">?</span> {t('help')}
            </button>
            <div className="panel" style={{ padding: '0.8rem 1rem', fontSize: '0.9rem' }}>
              <div className="amber display" style={{ fontSize: '1.3rem' }}>CREW · {t('credits')}</div>
              <p className="muted" style={{ margin: '0.3rem 0 0' }}>
                {lang === 'zh'
                  ? '指挥 AI 由 Triage · Dispatcher · Navigator · Watchdog 四个代理组成，致敬 Kiro Crew。全部 3D 资产与音效均为程序化生成。'
                  : 'The command AI is four agents — Triage, Dispatcher, Navigator, Watchdog — a nod to Kiro Crew. All 3D assets and audio are procedural.'}
              </p>
              <p className="muted" style={{ margin: '0.3rem 0 0' }}>{t('controlsHint')}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
