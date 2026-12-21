/** Debrief: stars, score breakdown, key moments from the black box, retry same seed (R13.2, R13.4). */
import { LEVELS, getLevel } from '../../config/levels';
import { downloadText, getCtrl } from '../../game/session';
import { serializeReplay } from '../../sim/blackbox/serialize';
import { missionStars, POINTS, rescueRate, stars } from '../../sim/scoring';
import { objectiveProgress } from '../../sim/step';
import type { BlackBoxEvent } from '../../sim/types';
import { useStore, useT } from '../../state/store';
import { launch, realTime } from '../actions';
import { describeEvent } from '../blackbox/describe';

const MOMENT_TYPES: Record<string, 'good' | 'bad' | 'ghost'> = {
  VICTIM_EXTRACTED: 'good',
  SIGNAL_GHOST: 'ghost',
  GHOST_WASTE: 'bad',
  DRONE_LOST: 'bad',
  AFTERSHOCK: 'bad',
  COLLAPSE: 'bad',
  LOW_BATTERY_RECALL: 'bad',
  PRIORITY_OVERRIDE: 'good',
  WIND_SHIFT: 'bad',
  VICTIM_LOST: 'bad',
};

export function keyMoments(events: readonly BlackBoxEvent[]): BlackBoxEvent[] {
  const out: BlackBoxEvent[] = [];
  let rescues = 0;
  let losses = 0;
  for (const e of events) {
    if (!MOMENT_TYPES[e.type]) continue;
    if (e.type === 'VICTIM_EXTRACTED' && rescues++ % 5 !== 0) continue;
    if (e.type === 'VICTIM_LOST' && losses++ % 4 !== 0) continue;
    out.push(e);
  }
  return out.slice(0, 12);
}

export function Results() {
  const t = useT();
  const res = useStore((s) => s.result);
  const lang = useStore((s) => s.settings.lang);
  const progress = useStore((s) => s.progress);
  const set = useStore((s) => s.set);
  if (!res) return null;
  const s = res.state;
  const cfg = getLevel(res.levelId);
  const rate = rescueRate(s.score);
  const star = cfg.objective ? missionStars(s) : stars(s.score);
  const won = s.status === 'won';
  const next = LEVELS.find((l) => l.unlockRequires === cfg.id && !l.endless);
  const nextUnlocked = next && progress.unlocked.includes(next.id);
  const moments = keyMoments(getCtrl()?.events() ?? []);
  const watch = (tick: number) => {
    const c = getCtrl();
    if (!c) return;
    set({ screen: 'game', blackBoxOpen: true });
    c.setReplayPlaying(false);
    c.viewAt(tick);
  };
  return (
    <div className="modal-back" style={{ background: 'rgba(0,0,0,0.72)', overflow: 'auto', padding: '2rem' }} data-testid="results">
      <div className="results">
        <div className="panel">
          <div className="panel-h">
            <span className="code">§99</span> {t('results')} · {cfg.name[lang]}
          </div>
          <div style={{ padding: '1rem 1.2rem' }}>
            <div className={`display ${won ? 'green' : 'amber'}`} style={{ fontSize: '2.2rem' }} data-testid="result-title">
              {cfg.objective ? t(won ? 'objDone' : 'objFailed') : cfg.endless ? t('endlessOver') : won ? t('won') : t('lostTitle')}
            </div>
            {cfg.objective && (
              <div className="muted" data-testid="result-objective">
                {t(`obj_${cfg.objective.kind}` as 'obj_VERIFY')} {Math.min(cfg.objective.count, objectiveProgress(s))}/{cfg.objective.count} · {realTime(s.endedAt)} / {realTime(cfg.durationTicks)}
              </div>
            )}
            <div className="stars" style={{ fontSize: '2.4rem' }} aria-label={`${t('stars')} ${star}/3`} data-testid="stars">
              {'★'.repeat(star)}
              <span className="muted">{'☆'.repeat(3 - star)}</span>
            </div>
            <div style={{ display: 'flex', gap: '2rem', alignItems: 'baseline', margin: '0.6rem 0 1rem' }}>
              <div>
                <div className="muted">{t('total')}</div>
                <div className="big" data-testid="final-score">{s.score.total}</div>
                {res.newBest && <div className="amber">★ {t('newBest')}</div>}
              </div>
              <div>
                <div className="muted">{t('rescueRate')}</div>
                <div className="big">{Math.round(rate * 100)}%</div>
                <div className="muted">{s.score.rescued}/{s.score.totalVictims}</div>
              </div>
            </div>
            <table>
              <tbody>
                <tr><td>{t('rescuedPts')}</td><td className="muted">{s.score.rescued}</td><td className="n green">+{s.score.rescued * POINTS.rescued}</td></tr>
                <tr><td>{t('vitalityPts')}</td><td /><td className="n green">+{Math.round(s.score.vitalityBonus)}</td></tr>
                <tr><td>{t('crashPts')}</td><td className="muted">{s.score.crashed}</td><td className="n red">{s.score.crashed * POINTS.crashed}</td></tr>
                <tr><td>{t('wastePts')}</td><td className="muted">{s.score.ghostWaste}</td><td className="n red">{s.score.ghostWaste * POINTS.ghostWaste}</td></tr>
                <tr><td><b>{t('total')}</b></td><td /><td className="n">{s.score.total}</td></tr>
              </tbody>
            </table>
            {res.verified !== null && <p className={res.verified ? 'green' : 'red'}>{t(res.verified ? 'replayVerified' : 'replayMismatch')}</p>}
            <p className="muted" style={{ fontSize: '0.875rem' }}>{t('seed')}: {res.seed} · {t('drillNotice')}</p>
            {!cfg.endless && !cfg.objective && !won && <p className="amber" style={{ fontSize: '0.9rem' }}>{t('unlockHint')}</p>}
          </div>
        </div>
        <div className="panel">
          <div className="panel-h">
            <span className="code">§04</span> {t('keyMoments')}
          </div>
          <div className="scroll" style={{ padding: '0.8rem', maxHeight: '22rem' }} data-testid="moments">
            {moments.length === 0 && <div className="muted">—</div>}
            {moments.map((e) => (
              <div key={e.seq} className={`moment ${MOMENT_TYPES[e.type] === 'bad' ? 'bad' : MOMENT_TYPES[e.type] === 'ghost' ? 'ghost' : ''}`} onClick={() => watch(e.tick)}>
                <span className="muted">T+{realTime(e.tick)}</span> {describeEvent(e, lang)}
                {e.reason && <div className="muted" style={{ fontSize: '0.875rem' }}>{e.reason}</div>}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', padding: '0 0.8rem 1rem' }}>
            {!res.fromReplay && (
              <button className="btn amber" onClick={() => launch(res.levelId, res.seed)} data-testid="retry-seed">{t('retrySeed')}</button>
            )}
            {next && nextUnlocked && !res.fromReplay && (
              <button className="btn" onClick={() => launch(next.id, next.defaultSeed)} data-testid="next-level">{t('nextLevel')}</button>
            )}
            <button className="btn" onClick={() => watch(0)} data-testid="watch-replay">{t('watchReplay')}</button>
            <button
              className="btn"
              data-testid="export-replay"
              onClick={() => {
                const c = getCtrl();
                if (!c) return;
                const f = c.exportReplay();
                downloadText(`ghost-signal-${f.levelId}-${f.seed}.json`, serializeReplay(f));
              }}
            >
              {t('export')}
            </button>
            <button className="btn red" onClick={() => set({ screen: 'menu' })} data-testid="results-menu">{t('mainMenu')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
