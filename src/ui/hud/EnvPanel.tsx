/** Time of day / season / scenic preset picker. Visual only — never changes the simulation. */
import { keyLabel } from '../../config/settings';
import { matchPreset, PRESETS, SEASONS, TIMES } from '../../render/envModel';
import { useStore, useT } from '../../state/store';

export const TIME_LABEL = {
  zh: { auto: '自动', dawn: '黎明', day: '白天', dusk: '黄昏', night: '夜晚' },
  en: { auto: 'Auto', dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' },
} as const;
export const SEASON_LABEL = {
  zh: { spring: '春', summer: '夏', autumn: '秋', winter: '冬' },
  en: { spring: 'Spring', summer: 'Summer', autumn: 'Autumn', winter: 'Winter' },
} as const;

export function EnvButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const time = useStore((s) => s.settings.timeOfDay);
  const season = useStore((s) => s.settings.season);
  const lang = useStore((s) => s.settings.lang);
  return (
    <button className={`btn sm ${open ? 'on' : ''}`} onClick={onToggle} data-testid="env-btn" title={lang === 'zh' ? '时间与季节' : 'Time & season'}>
      {lang === 'zh' ? `环境 · ${TIME_LABEL.zh[time]} · ${SEASON_LABEL.zh[season]}` : `Scene · ${TIME_LABEL.en[time]} · ${SEASON_LABEL.en[season]}`}
    </button>
  );
}

export function EnvPanel({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useStore((x) => x.settings);
  const update = useStore((x) => x.updateSettings);
  const zh = s.lang === 'zh';
  const active = matchPreset(s.timeOfDay, s.season);
  return (
    <div className="panel envpanel" data-testid="env-panel">
      <div className="panel-h">
        <span className="code">☼</span> {zh ? '环境 · 美景' : 'Scene'}
        <span className="sp" />
        <button className="btn sm" onClick={onClose} aria-label={t('close')}>×</button>
      </div>
      <div className="body">
        <div className="lbl">
          {zh ? '时间' : 'Time'} <span className="kbd">{keyLabel(s.keys.cycleTime)}</span>
        </div>
        <div className="row">
          {TIMES.map((v) => (
            <button key={v} className={`btn sm ${s.timeOfDay === v ? 'on' : ''}`} onClick={() => update({ timeOfDay: v })} data-testid={`time-${v}`}>
              {TIME_LABEL[s.lang][v]}
            </button>
          ))}
        </div>
        <div className="lbl">
          {zh ? '季节' : 'Season'} <span className="kbd">{keyLabel(s.keys.cycleSeason)}</span>
        </div>
        <div className="row">
          {SEASONS.map((v) => (
            <button key={v} className={`btn sm ${s.season === v ? 'on' : ''}`} onClick={() => update({ season: v })} data-testid={`season-${v}`}>
              {SEASON_LABEL[s.lang][v]}
            </button>
          ))}
        </div>
        <div className="lbl">{zh ? '美景' : 'Scenic presets'}</div>
        <div className="presets">
          {PRESETS.map((p) => (
            <button key={p.id} className={`btn sm preset ${active?.id === p.id ? 'on' : ''}`} onClick={() => update({ timeOfDay: p.time, season: p.season })} data-testid={`preset-${p.id}`}>
              {zh ? p.zh : p.en}
            </button>
          ))}
        </div>
        <p className="muted note">
          {zh ? '「自动」随游戏时钟从午夜走到黎明。环境只改变画面，不影响模拟、得分或回放。' : '"Auto" follows the game clock from midnight to dawn. Scenery is visual only: it never changes the simulation, score or replays.'}
        </p>
      </div>
    </div>
  );
}
