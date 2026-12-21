import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/vt323/400.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource/noto-sans-sc/400.css';
import '@fontsource/noto-sans-sc/700.css';
import './ui/styles.css';
import './ui/theme-seoul.css';
import { App } from './ui/App';
import { MobileBlock, NoWebGL } from './ui/menus/Fallbacks';
import { logError } from './persistence/db';
import { useStore } from './state/store';
import { getCtrl, getRenderer } from './game/session';

function isMobile(): boolean {
  const ua = navigator.userAgent;
  const touchOnly = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (touchOnly && Math.min(screen.width, screen.height) < 820);
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

// global error capture → "系统故障" screen (R20.3)
const fatal = (msg: string, stack?: string) => {
  void logError(msg, stack);
  useStore.getState().set({ fatal: msg });
};
window.addEventListener('error', (e) => {
  if (e.error instanceof Error) fatal(e.error.message, e.error.stack);
});
window.addEventListener('unhandledrejection', (e) => {
  const r: unknown = e.reason;
  fatal(r instanceof Error ? r.message : String(r), r instanceof Error ? r.stack : undefined);
});

const params = new URLSearchParams(location.search);
if (params.get('e2e') === '1') {
  // read-only debug handle for Playwright
  (window as unknown as { __gs: unknown }).__gs = { store: useStore, ctrl: getCtrl, renderer: getRenderer };
}
const root = createRoot(document.getElementById('root') as HTMLElement);
const forced = params.get('force');
if ((isMobile() && forced !== 'desktop') || forced === 'mobile') root.render(<MobileBlock />);
else if (!hasWebGL() || forced === 'nowebgl') root.render(<NoWebGL />);
else
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
