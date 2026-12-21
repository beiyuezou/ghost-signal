import { useRef, useState } from 'react';
import { LEVELS } from '../../config/levels';
import { ensureAudio } from '../../game/session';
import { deserializeReplay } from '../../sim/blackbox/serialize';
import { useStore, useT } from '../../state/store';
import { launch, randomSeed } from '../actions';
import { Icon } from '../Icon';
import { UNIT_GLYPH, UNIT_NAME } from '../../render/unitMesh';
import { realTime } from '../actions';

export function MainMenu() {
  const t = useT();
  const progress = useStore((s) => s.progress);
  const lang = useStore((s) => s.settings.lang);
  const reduce = useStore((s) => s.settings.reduceFlashing);
  const theme = useStore((s) => s.settings.theme);
  const update = useStore((s) => s.updateSettings);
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

  const levels = LEVELS.filter((l) => !l.tutorial && !l.objective);
  const missions = LEVELS.filter((l) => l.objective);
  return (
    <div className="screen" data-testid="main-menu">
      <div className="screen-bg" />
      <div className="menu">
        <div className="theme-switch" role="group" aria-label={t('theme')}>
          <button className={`btn sm ${theme === 'seoul' ? 'on' : ''}`} onClick={() => update({ theme: 'seoul' })} data-testid="menu-theme-seoul">{t('themeSeoul')}</button>
          <button className={`btn sm ${theme === 'crt' ? 'on' : ''}`} onClick={() => update({ theme: 'crt' })} data-testid="menu-theme-crt">{t('themeCrt')}</button>
        </div>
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
                          {t('start')} <Icon name="play" size="0.75em" />
                        </button>
                        <label className="muted" style={{ fontSize: '0.875rem' }}>
                          {t('seed')}{' '}
                          <input
                            type="text"
                            inputMode="numeric"
                            value={seeds[l.id] ?? String(l.defaultSeed)}
                            onChange={(e) => setSeeds({ ...seeds, [l.id]: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                            className="seed-input"
                            aria-label={`${l.name[lang]} ${t('seed')}`}
                          />
                        </label>
                        <button className="btn sm" onClick={() => setSeeds({ ...seeds, [l.id]: String(randomSeed()) })} title={t('randomSeed')} aria-label={t('randomSeed')}><Icon name="refresh" /></button>
                        {best && <span className="muted" style={{ fontSize: '0.875rem' }}>{t('best')} {best.score}</span>}
                      </>
                    ) : (
                      <span className="muted lockline"><Icon name="lock" /> {t('locked')} · {t('unlockHint')}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="menu-col">
            <div className="panel missions" data-testid="missions">
              <div className="missions-h">
                <span className="t">{t('missionMode')}</span>
                <span className="muted">{t('missionHint')}</span>
              </div>
              {missions.map((l) => {
                const o = l.objective!;
                const best = progress.best[l.id];
                return (
                  <div key={l.id} className="mission" data-testid={`mission-${l.id}`}>
                    <span className="mg" aria-hidden>{UNIT_GLYPH[o.start]}</span>
                    <div className="mt">
                      <b>{l.name[lang]}</b>
                      <span className="muted">
                        {t(`obj_${o.kind}` as 'obj_VERIFY')} ×{o.count} · {realTime(l.durationTicks)} · {t('startIn')} {UNIT_NAME[lang][o.start]}
                        {best && <span className="stars"> {'★'.repeat(best.stars)}</span>}
                      </span>
                    </div>
                    <button className="btn sm amber" onClick={() => go(l.id, l.defaultSeed)} data-testid={`start-${l.id}`}>
                      {t('start')} <Icon name="play" size="0.75em" />
                    </button>
                  </div>
                );
              })}
            </div>
            <button className="btn menu-btn" onClick={() => go('tutorial', LEVELS[0]?.defaultSeed ?? 1)} data-testid="start-tutorial">
              <span className="n">00</span> {progress.tutorialDone ? t('tutorialReplay') : t('tutorial')}
            </button>
            <button className="btn menu-btn" onClick={() => set({ modal: 'replays' })} data-testid="open-replays">
              <span className="n"><Icon name="replay" /></span> {t('replays')}
            </button>
            <button className="btn menu-btn" onClick={() => file.current?.click()} data-testid="import-replay">
              <span className="n"><Icon name="upload" /></span> {t('importReplay')}
            </button>
            <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void onImport(e.target.files?.[0])} data-testid="import-file" />
            <button className="btn menu-btn" onClick={() => set({ modal: 'settings' })} data-testid="open-settings">
              <span className="n"><Icon name="settings" /></span> {t('settings')}
            </button>
            <button className="btn menu-btn" onClick={() => set({ modal: 'help' })}>
              <span className="n"><Icon name="help" /></span> {t('help')}
            </button>
            <div className="panel credit">
              <div className="amber display credit-h">CREW · {t('credits')}</div>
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
