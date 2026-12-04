/** Guided drill (R19): radar → thermal → accept plan → rescue → black box. */
import { useEffect } from 'react';
import { keyLabel } from '../../config/settings';
import type { WorldState } from '../../sim/types';
import { useStore, useT } from '../../state/store';
import { launch } from '../actions';
import { getLevel } from '../../config/levels';

interface Step {
  zh: string;
  en: string;
  done: (s: WorldState, ui: { radarClicked: boolean; bbOpen: boolean; thermal: boolean }) => boolean;
}

const first = (s: WorldState) => s.signals[0];

export const STEPS: Step[] = [
  {
    zh: '雷达扫描线每 4 秒转一圈，只有被扫过的信号才会出现。等待琥珀色菱形出现，然后点击雷达上的光点。',
    en: 'The radar sweeps every 4 s; only swept signals appear. Wait for an amber diamond, then click the dot on the radar.',
    done: (s, ui) => ui.radarClicked && s.signals.some((x) => x.firstSeen >= 0),
  },
  {
    zh: '可信度只有 42%。按 {thermal} 打开热成像，在信号圈附近点击地面扫描——真有人就会有热源。',
    en: 'Credibility is only 42%. Press {thermal} for thermal imaging and click the ground near the signal ring — real people glow.',
    done: (s) => (first(s)?.state ?? 'DETECTED') !== 'DETECTED',
  },
  {
    zh: 'CREW 已生成救援方案（投送补给 + 吊运）。按 {accept} 或点击「确认方案」。',
    en: 'CREW drafted a plan (supply drop + extraction). Press {accept} or click "Accept plan".',
    done: (s) => s.missions.some((m) => m.status === 'ACTIVE' || m.status === 'DONE'),
  },
  {
    zh: '无人机已出动。按 2 或 3 加速时间，等待吊运无人机救出第一位被困者。',
    en: 'Drones are airborne. Press 2 or 3 to speed up and wait for the Lifter to extract the first survivor.',
    done: (s) => s.score.rescued >= 1,
  },
  {
    zh: '每个决定都写进了黑匣子。按 {bb} 打开黑匣子，查看 CREW 的理由。',
    en: 'Every decision is in the black box. Press {bb} to open it and read CREW’s reasons.',
    done: (_s, ui) => ui.bbOpen,
  },
];

export function Tutorial() {
  const t = useT();
  const step = useStore((s) => s.tutorialStep);
  const snap = useStore((s) => s.snap);
  const radarClicked = useStore((s) => s.radarClicked);
  const bbOpen = useStore((s) => s.blackBoxOpen);
  const thermal = useStore((s) => s.thermal.active);
  const lang = useStore((s) => s.settings.lang);
  const keys = useStore((s) => s.settings.keys);
  const set = useStore((s) => s.set);
  const updateProgress = useStore((s) => s.updateProgress);

  useEffect(() => {
    if (step === 1) set({ blackBoxOpen: false });
  }, [step, set]);

  useEffect(() => {
    if (!snap || step < 1 || step > STEPS.length) return;
    const st = STEPS[step - 1] as Step;
    if (st.done(snap, { radarClicked, bbOpen, thermal })) {
      const next = step + 1;
      set({ tutorialStep: next });
      if (next > STEPS.length) updateProgress((p) => ({ ...p, tutorialDone: true }));
    }
  }, [snap, step, radarClicked, bbOpen, thermal, set, updateProgress]);

  if (step < 1) return null;
  const done = step > STEPS.length;
  const st = STEPS[Math.min(step, STEPS.length) - 1] as Step;
  const text = (lang === 'zh' ? st.zh : st.en)
    .replace('{thermal}', keyLabel(keys.thermal))
    .replace('{accept}', keyLabel(keys.acceptPlan))
    .replace('{bb}', keyLabel(keys.blackBox));
  return (
    <div className="panel tutorial" data-testid="tutorial">
      <div className="panel-h">
        <span className="code">DRILL</span> {t('tutorial')}
        <span className="sp" />
        <span className="muted" style={{ fontSize: '1rem' }}>{Math.min(step, STEPS.length)}/{STEPS.length}</span>
      </div>
      <div className="body">
        {done ? (
          <p className="green" data-testid="tutorial-done">{t('tutorialDone')}</p>
        ) : (
          <>
            <div className="step">STEP {step}</div>
            <p style={{ margin: '0.3rem 0 0' }} data-testid="tutorial-text">{text}</p>
          </>
        )}
      </div>
      <div className="foot">
        {done ? (
          <>
            <button className="btn" onClick={() => set({ tutorialStep: 0 })}>{t('close')}</button>
            <button className="btn amber" onClick={() => launch('level1', getLevel('level1').defaultSeed)} data-testid="to-level1">{t('toLevel1')}</button>
          </>
        ) : (
          <button
            className="btn sm"
            data-testid="tutorial-skip"
            onClick={() => {
              set({ tutorialStep: 0, blackBoxOpen: true });
              updateProgress((p) => ({ ...p, tutorialDone: true }));
            }}
          >
            {t('skip')}
          </button>
        )}
      </div>
    </div>
  );
}
