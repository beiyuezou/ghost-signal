/** Global error boundary → "系统故障" recovery screen (R20.3). */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logError } from '../persistence/db';
import { unmountGame } from '../game/session';
import { useStore } from '../state/store';
import { translate } from '../i18n';

interface State {
  error: string | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(e: unknown): State {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    void logError(error.message, `${error.stack ?? ''}\n${info.componentStack ?? ''}`);
  }

  override render(): ReactNode {
    const fatal = this.state.error ?? null;
    if (!fatal) return this.props.children;
    return <CrashScreen message={fatal} onRecover={() => this.setState({ error: null })} />;
  }
}

export function CrashScreen({ message, onRecover }: { message: string; onRecover: () => void }) {
  const lang = useStore.getState().settings.lang;
  const t = (k: Parameters<typeof translate>[1]) => translate(lang, k);
  const recover = (toMenu: boolean) => {
    unmountGame();
    const st = useStore.getState();
    st.set({ fatal: null, screen: toMenu ? 'menu' : st.launch ? 'game' : 'menu', launch: st.launch ? { ...st.launch, nonce: st.launch.nonce + 1000 } : null });
    onRecover();
  };
  return (
    <div className="screen" data-testid="crash">
      <div className="screen-bg" />
      <div className="panel" style={{ maxWidth: '38rem', padding: '2rem', textAlign: 'center', borderColor: 'var(--red)' }}>
        <h1 className="logo" style={{ fontSize: '4rem', color: 'var(--red)' }}>{t('crashTitle')}</h1>
        <p>{t('crashBody')}</p>
        <pre className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: '0.875rem', textAlign: 'left', maxHeight: '8rem', overflow: 'auto' }}>{message}</pre>
        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center' }}>
          <button className="btn amber" onClick={() => recover(false)}>{t('retry')}</button>
          <button className="btn" onClick={() => recover(true)}>{t('mainMenu')}</button>
        </div>
      </div>
    </div>
  );
}
