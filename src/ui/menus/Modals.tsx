import { useEffect, useState } from 'react';
import { ACTIONS, keyLabel } from '../../config/settings';
import { LEVELS } from '../../config/levels';
import { ACTION_LABEL } from '../../i18n';
import { listReplays, type StoredReplay } from '../../persistence/db';
import { deserializeReplay } from '../../sim/blackbox/serialize';
import { downloadText, ensureAudio } from '../../game/session';
import { useStore, useT } from '../../state/store';
import { launch } from '../actions';

export function HelpModal() {
  const t = useT();
  const s = useStore((x) => x.settings);
  const set = useStore((x) => x.set);
  return (
    <div className="modal-back" onClick={() => set({ modal: null })} data-testid="help">
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-h">
          <span className="code">?</span> {t('help')}
          <span className="sp" />
          <button className="btn sm" onClick={() => set({ modal: null })}>×</button>
        </div>
        <div className="body scroll">
          <p className="muted" style={{ marginTop: 0 }}>{t('controlsHint')}</p>
          <div className="helpgrid">
            {ACTIONS.map((a) => (
              <div key={a} style={{ display: 'contents' }}>
                <span>{ACTION_LABEL[s.lang][a]}</span>
                <span className="kbd">{keyLabel(s.keys[a])}</span>
              </div>
            ))}
          </div>
          <p className="muted">{t('dragHint')}</p>
          <p className="muted">
            {t('piloting')}：{t('pilotKeys')} · {t('droneKeys')}
          </p>
        </div>
      </div>
    </div>
  );
}

export function ReplaysModal() {
  const t = useT();
  const set = useStore((x) => x.set);
  const lang = useStore((x) => x.settings.lang);
  const toast = useStore((x) => x.toast);
  const [items, setItems] = useState<StoredReplay[] | null>(null);
  useEffect(() => {
    void listReplays().then(setItems);
  }, []);
  return (
    <div className="modal-back" onClick={() => set({ modal: null })} data-testid="replays">
      <div className="panel modal" onClick={(e) => e.stopPropagation()}>
        <div className="panel-h">
          <span className="code">◉</span> {t('replays')}
          <span className="sp" />
          <button className="btn sm" onClick={() => set({ modal: null })}>×</button>
        </div>
        <div className="body scroll">
          {items === null && <div className="muted">…</div>}
          {items?.length === 0 && <div className="muted">—</div>}
          {items?.map((r) => {
            const lvl = LEVELS.find((l) => l.id === r.levelId);
            return (
              <div key={r.id} className="moment" style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                <span style={{ flex: 1 }}>
                  {lvl?.name[lang] ?? r.levelId} · {t('seed')} {r.seed} · {t('score')} {r.score}
                  <div className="muted" style={{ fontSize: '0.875rem' }}>{new Date(r.createdAt).toLocaleString()}</div>
                </span>
                <button
                  className="btn sm"
                  onClick={() => {
                    try {
                      ensureAudio();
                      launch(r.levelId, r.seed, deserializeReplay(r.json));
                    } catch {
                      toast(t('replayInvalid'), 'danger');
                    }
                  }}
                >
                  ▶
                </button>
                <button className="btn sm" onClick={() => downloadText(`ghost-signal-${r.levelId}-${r.seed}.json`, r.json)}>{t('export')}</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
