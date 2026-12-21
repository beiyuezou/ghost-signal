/** Black Box terminal: filtered event stream, timeline scrubbing, JSON export (R12). */
import { useEffect, useMemo, useRef } from 'react';
import { keyLabel } from '../../config/settings';
import { downloadText, getCtrl } from '../../game/session';
import { serializeReplay } from '../../sim/blackbox/serialize';
import type { BlackBoxEvent, EventSource } from '../../sim/types';
import { useStore, useT } from '../../state/store';
import { realTime } from '../actions';
import { describeEvent } from './describe';

const SOURCES: EventSource[] = ['PLAYER', 'TRIAGE', 'DISPATCHER', 'NAVIGATOR', 'WATCHDOG', 'WORLD'];
const TYPES = ['SIGNAL_DETECTED', 'SIGNAL_CONFIRMED', 'SIGNAL_GHOST', 'PLAN_PROPOSED', 'MISSION_ACTIVE', 'PATH_COMMITTED', 'FAULT', 'VICTIM_EXTRACTED', 'DRONE_LOST', 'AFTERSHOCK', 'COLLAPSE'];

export function BlackBox() {
  const t = useT();
  const open = useStore((s) => s.blackBoxOpen);
  const logVersion = useStore((s) => s.logVersion);
  const viewTick = useStore((s) => s.viewTick);
  const liveTick = useStore((s) => s.liveTick);
  const sources = useStore((s) => s.bbSources);
  const type = useStore((s) => s.bbType);
  const lang = useStore((s) => s.settings.lang);
  const key = useStore((s) => s.settings.keys.blackBox);
  const paused = useStore((s) => s.paused);
  const replayMode = useStore((s) => s.replayMode);
  const status = useStore((s) => s.snap?.status);
  const replayProgress = useStore((s) => s.replayProgress);
  const set = useStore((s) => s.set);
  const term = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const lines = useMemo(() => {
    void logVersion;
    const c = getCtrl();
    if (!c || !open) return [] as (BlackBoxEvent | { tick: number; source: 'SYSTEM'; type: string; seq: number; payload: null; reason?: string })[];
    const upTo = viewTick ?? Infinity;
    const srcSet = sources ? new Set(sources) : null;
    const evs: (BlackBoxEvent | { tick: number; source: 'SYSTEM'; type: string; seq: number; payload: null; reason?: string })[] = [];
    const all = c.events();
    for (let i = all.length - 1; i >= 0 && evs.length < 220; i--) {
      const e = all[i] as BlackBoxEvent;
      if (e.tick > upTo) continue;
      if (srcSet && !srcSet.has(e.source)) continue;
      if (type && e.type !== type) continue;
      // steering inputs are recorded for replays but would flood the terminal
      if (e.type === 'COMMAND' && (e.payload as { command?: { t?: string } } | null)?.command?.t === 'PILOT_INPUT') continue;
      if (!type && !srcSet && (e.type === 'COMMAND' || e.type === 'DRONE_ON_TASK')) continue;
      evs.push(e);
    }
    if (!srcSet && !type) for (const n of c.notes) if (n.tick <= upTo) evs.push({ tick: n.tick, source: 'SYSTEM', type: 'NOTE', seq: -1, payload: null, reason: n.text });
    evs.sort((a, b) => a.tick - b.tick || a.seq - b.seq);
    return evs.slice(-220);
  }, [logVersion, viewTick, sources, type, open]);

  useEffect(() => {
    const el = term.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const finished = status !== 'running';
  const max = liveTick;
  const value = viewTick ?? liveTick;
  const scrub = (v: number) => {
    const c = getCtrl();
    if (!c) return;
    if (!finished && !replayMode && !paused) set({ paused: true });
    c.viewAt(!replayMode && v >= liveTick ? null : v);
  };
  const toggleSource = (s: EventSource) => {
    const cur = new Set(sources ?? []);
    if (cur.has(s)) cur.delete(s);
    else cur.add(s);
    set({ bbSources: cur.size ? [...cur] : null });
  };
  const exportJson = () => {
    const c = getCtrl();
    if (!c) return;
    const f = c.exportReplay();
    downloadText(`ghost-signal-${f.levelId}-${f.seed}-T${f.finalTick}.json`, serializeReplay(f));
  };
  const playing = getCtrl()?.replayIsPlaying ?? false;

  return (
    <div className={`panel bb ${open ? '' : 'closed'}`} data-testid="blackbox">
      <div className="panel-h">
        <span className="code">§04</span> {t('blackBox')}
        <span className="kbd" style={{ fontSize: '0.875rem' }}>{keyLabel(key)}</span>
        <span className="sp" />
        {open && <button className="btn sm" onClick={exportJson} data-testid="bb-export">{t('export')}</button>}
        <button className="btn sm" onClick={() => set({ blackBoxOpen: !open })} data-testid="bb-toggle">{open ? '−' : '+'}</button>
      </div>
      {open && (
        <>
          <div className="filters frow">
            <button className={`btn sm ${!sources && !type ? 'on' : ''}`} onClick={() => set({ bbSources: null, bbType: null })}>{t('filterAll')}</button>
            {SOURCES.map((s) => (
              <button key={s} className={`btn sm src-${s} ${sources?.includes(s) ? 'on' : ''}`} onClick={() => toggleSource(s)} data-testid={`bb-src-${s}`}>
                {s.slice(0, 4)}
              </button>
            ))}
            <select className="btn sm" value={type ?? ''} onChange={(e) => set({ bbType: e.target.value || null })} aria-label="type filter" data-testid="bb-type">
              <option value="">TYPE</option>
              {TYPES.map((x) => (
                <option key={x} value={x}>{x}</option>
              ))}
            </select>
          </div>
          <div
            className="term scroll"
            ref={term}
            data-testid="bb-term"
            onScroll={(e) => {
              const el = e.currentTarget;
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
            }}
          >
            {lines.map((e, i) => (
              <div className="line" key={`${e.seq}-${i}`} onClick={() => (paused || finished || replayMode) && scrub(e.tick)} title={e.reason}>
                <span className="t">[T+{realTime(e.tick)}]</span> <span className={`src src-${e.source}`}>{e.source}</span> {e.source === 'SYSTEM' ? e.reason : describeEvent(e as BlackBoxEvent, lang)}
                {e.source !== 'SYSTEM' && e.reason ? <span className="muted"> — {e.reason}</span> : null}
              </div>
            ))}
          </div>
          <div className="timeline">
            <span className="muted" style={{ fontSize: '0.875rem' }}>{t('timeline')}</span>
            {(replayMode || finished) && (
              <button
                className="btn sm"
                data-testid="replay-play"
                disabled={replayProgress !== null}
                onClick={() => {
                  const c = getCtrl();
                  if (!c) return;
                  if ((viewTick ?? max) >= max) c.viewAt(0);
                  c.setReplayPlaying(!playing);
                  set({ logVersion: logVersion + 0.001 });
                }}
              >
                {playing ? '||' : '▶'}
              </button>
            )}
            <input
              type="range"
              min={0}
              max={Math.max(1, max)}
              value={value}
              disabled={replayProgress !== null}
              onChange={(e) => scrub(Number(e.target.value))}
              aria-label={t('timeline')}
              data-testid="timeline"
            />
            <span className={`tag ${viewTick === null ? 'live' : ''}`}>{viewTick === null ? `● ${t('live')}` : `T+${realTime(value)}`}</span>
            {viewTick !== null && !replayMode && !finished && (
              <button className="btn sm" onClick={() => getCtrl()?.viewAt(null)}>{t('backToLive')}</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
