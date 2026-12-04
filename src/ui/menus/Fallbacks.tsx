import { useStore, useT } from '../../state/store';

export function InfoScreen({ title, body, icon, testid, children }: { title: string; body: string; icon: string; testid: string; children?: React.ReactNode }) {
  return (
    <div className="screen" data-testid={testid}>
      <div className="screen-bg" />
      <div className="panel" style={{ maxWidth: '36rem', padding: '2rem', textAlign: 'center' }}>
        <div className="warn-icon">{icon}</div>
        <h1 className="display amber" style={{ fontSize: '2.6rem', margin: '0.4rem 0' }}>{title}</h1>
        <p style={{ lineHeight: 1.7 }}>{body}</p>
        {children}
      </div>
    </div>
  );
}

export function MobileBlock() {
  const t = useT();
  return <InfoScreen testid="mobile-block" icon="🖥" title={t('mobileTitle')} body={t('mobileBody')} />;
}

export function NoWebGL() {
  const t = useT();
  return <InfoScreen testid="no-webgl" icon="◌" title={t('webglTitle')} body={t('webglBody')} />;
}

export function Photosensitivity() {
  const t = useT();
  const set = useStore((s) => s.set);
  const updateSettings = useStore((s) => s.updateSettings);
  const updateProgress = useStore((s) => s.updateProgress);
  const ack = (reduce: boolean) => {
    if (reduce) updateSettings({ reduceFlashing: true, fxIntensity: 0 });
    updateProgress((p) => ({ ...p, warningAck: true }));
    set({ screen: 'menu' });
  };
  return (
    <InfoScreen testid="photo-warning" icon="⚠" title={t('photoTitle')} body={t('photoBody')}>
      <p className="muted" style={{ fontSize: '0.9rem' }}>{t('drillNoticeLong')}</p>
      <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap', marginTop: '1rem' }}>
        <button className="btn amber" onClick={() => ack(true)} data-testid="photo-reduce">{t('photoReduce')}</button>
        <button className="btn" onClick={() => ack(false)} data-testid="photo-continue" autoFocus>{t('photoContinue')}</button>
      </div>
    </InfoScreen>
  );
}
