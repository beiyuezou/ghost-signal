import { expect, type Page } from '@playwright/test';

export interface Watch {
  errors: string[];
}

export function watchConsole(page: Page): Watch {
  const w: Watch = { errors: [] };
  page.on('console', (m) => {
    if (m.type() === 'error') w.errors.push(m.text());
  });
  page.on('pageerror', (e) => w.errors.push(`pageerror: ${e.message}`));
  return w;
}

/** Boot with fresh storage, dismiss the photosensitivity warning, land on the menu. */
export async function boot(page: Page, query = 'e2e=1'): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(page.getByTestId('photo-warning').or(page.getByTestId('main-menu'))).toBeVisible();
  if (await page.getByTestId('photo-warning').isVisible()) await page.getByTestId('photo-continue').click();
  await expect(page.getByTestId('main-menu')).toBeVisible();
}

type Snap = { tick: number; status: string; signals: { id: string; state: string; firstSeen: number; pos: { x: number; z: number } }[]; city: { base: { x: number; z: number }; size: number }; score: { rescued: number; total: number } };

export async function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => {
    const gs = (window as unknown as { __gs: { store: { getState(): { snap: unknown } } } }).__gs;
    return gs.store.getState().snap as never;
  });
}

export async function setUi(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((p) => {
    const gs = (window as unknown as { __gs: { store: { getState(): { set(p: unknown): void } } } }).__gs;
    gs.store.getState().set(p);
  }, patch);
}
