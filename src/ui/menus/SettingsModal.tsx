import { useEffect, useState } from 'react';
import { ACTIONS, DEFAULT_KEYS, keyLabel, type Action, type Quality, type Theme } from '../../config/settings';
import { ACTION_LABEL } from '../../i18n';
import { setVolumes } from '../../audio/synth';
import { useStore, useT } from '../../state/store';
import { SEASONS, TIMES } from '../../render/envModel';
import { SEASON_LABEL, TIME_LABEL } from '../hud/EnvPanel';

export function SettingsModal() {
  const t = useT();
  const s = useStore((x) => x.settings);
  const update = useStore((x) => x.updateSettings);
  const set = useStore((x) => x.set);
  const [rebinding, setRebinding] = useState<Action | null>(null);

  useEffect(() => {
    setVolumes(s.musicVolume, s.sfxVolume, s.voiceVolume);
  }, [s.musicVolume, s.sfxVolume, s.voiceVolume]);

  useEffect(() => {
    if (!rebinding) return;
    (window as unknown as { __rebinding?: boolean }).__rebinding = true;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const keys = { ...s.keys };
        // swap with any action already using this key
        const clash = (Object.keys(keys) as Action[]).find((a) => keys[a] === e.code);
        if (clash) keys[clash] = keys[rebinding];
        keys[rebinding] = e.code;
        update({ keys });
      }
      setRebinding(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      setTimeout(() => ((window as unknown as { __rebinding?: boolean }).__rebinding = false), 0);
    };
  }, [rebinding, s.keys, update]);

  const range = (label: string, v: number, on: (n: number) => void, min = 0, max = 1, step = 0.05, testid?: string) => (
    <>
      <label>{label}</label>
      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
        <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(Number(e.target.value))} aria-label={label} data-testid={testid} />
        <span className="muted" style={{ width: '3.5rem' }}>{max > 1.01 ? `${Math.round(v * 100)}%` : Math.round(v * 100)}</span>
      </div>
    </>
  );

  return (
    <div className="modal-back" onClick={() => set({ modal: null })} data-testid="settings">
      <div className="panel modal" style={{ width: 'min(46rem, 94vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className="panel-h">
          <span className="code">⚙</span> {t('settings')}
          <span className="sp" />
          <button className="btn sm" onClick={() => set({ modal: null })} data-testid="settings-close">×</button>
        </div>
        <div className="body scroll">
          <div className="form" style={{ padding: 0 }}>
            <label>{t('theme')}</label>
            <div className="seg">
              {(['seoul', 'crt'] as Theme[]).map((th) => (
                <button key={th} className={`btn sm ${s.theme === th ? 'on' : ''}`} onClick={() => update({ theme: th })} data-testid={`theme-${th}`}>
                  {t(th === 'seoul' ? 'themeSeoul' : 'themeCrt')}
                </button>
              ))}
            </div>
            <label>{t('quality')}</label>
            <div style={{ display: 'flex', gap: '0.3rem' }}>
              {(['low', 'medium', 'high'] as Quality[]).map((q) => (
                <button key={q} className={`btn sm ${s.quality === q ? 'on' : ''}`} onClick={() => update({ quality: q })} data-testid={`quality-${q}`}>
                  {t(q)}
                </button>
              ))}
            </div>
            <label>{t('autoQuality')}</label>
            <input type="checkbox" checked={s.autoQuality} onChange={(e) => update({ autoQuality: e.target.checked })} />
            {range(t('music'), s.musicVolume, (v) => update({ musicVolume: v }), 0, 1, 0.05, 'vol-music')}
            {range(t('sfx'), s.sfxVolume, (v) => update({ sfxVolume: v }), 0, 1, 0.05, 'vol-sfx')}
            {range(t('voice'), s.voiceVolume, (v) => update({ voiceVolume: v }), 0, 1, 0.05, 'vol-voice')}
            {range(t('fx'), s.fxIntensity, (v) => update({ fxIntensity: v }), 0, 1, 0.05, 'fx')}
            <label>{t('reduceFlashing')}</label>
            <input type="checkbox" checked={s.reduceFlashing} onChange={(e) => update({ reduceFlashing: e.target.checked })} data-testid="reduce-flashing" />
            <label>{t('crtOverlay')}</label>
            <input type="checkbox" checked={s.crtOverlay} onChange={(e) => update({ crtOverlay: e.target.checked })} />
            {range(t('uiScale'), s.uiScale, (v) => update({ uiScale: v }), 1, 1.5, 0.05, 'ui-scale')}
            <label>{s.lang === 'zh' ? '时间' : 'Time of day'}</label>
            <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
              {TIMES.map((v) => (
                <button key={v} className={`btn sm ${s.timeOfDay === v ? 'on' : ''}`} onClick={() => update({ timeOfDay: v })}>{TIME_LABEL[s.lang][v]}</button>
              ))}
            </div>
            <label>{s.lang === 'zh' ? '季节' : 'Season'}</label>
            <div style={{ display: 'flex', gap: '0.3rem' }}>
              {SEASONS.map((v) => (
                <button key={v} className={`btn sm ${s.season === v ? 'on' : ''}`} onClick={() => update({ season: v })}>{SEASON_LABEL[s.lang][v]}</button>
              ))}
            </div>
            <label>{t('language')}</label>
            <div style={{ display: 'flex', gap: '0.3rem' }}>
              <button className={`btn sm ${s.lang === 'zh' ? 'on' : ''}`} onClick={() => update({ lang: 'zh' })}>中文</button>
              <button className={`btn sm ${s.lang === 'en' ? 'on' : ''}`} onClick={() => update({ lang: 'en' })} data-testid="lang-en">English</button>
            </div>
          </div>
          <div className="panel-h" style={{ marginTop: '1rem' }}>
            {t('keybinds')}
            <span className="sp" />
            <button className="btn sm" onClick={() => update({ keys: { ...DEFAULT_KEYS } })}>{t('resetKeys')}</button>
          </div>
          <div className="keys scroll" style={{ paddingTop: '0.6rem' }}>
            {ACTIONS.map((a) => (
              <div key={a} style={{ display: 'contents' }}>
                <span>{ACTION_LABEL[s.lang][a]}</span>
                <button className={`btn sm ${rebinding === a ? 'on amber' : ''}`} onClick={() => setRebinding(a)} data-testid={`bind-${a}`}>
                  {rebinding === a ? t('pressKey') : keyLabel(s.keys[a])}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
