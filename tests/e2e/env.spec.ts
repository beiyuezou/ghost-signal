import { expect, test } from '@playwright/test';
import { boot, snap, watchConsole } from './helpers';

type GS = { store: { getState(): { settings: { timeOfDay: string; season: string } } }; renderer(): { drawCalls(): number } | null };

test('environment panel: time, season and scenic presets switch without errors and leave the sim alone', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const w = watchConsole(page);
  await boot(page, 'e2e=1&turbo=4');
  await page.getByTestId('start-level1').click();
  await expect(page.getByTestId('topbar')).toBeVisible();

  await page.getByTestId('env-btn').click();
  await expect(page.getByTestId('env-panel')).toBeVisible();

  const env = () => page.evaluate(() => (window as unknown as { __gs: GS }).__gs.store.getState().settings);
  await page.getByTestId('time-day').click();
  await page.getByTestId('season-winter').click();
  expect(await env()).toMatchObject({ timeOfDay: 'day', season: 'winter' });

  for (const id of ['sakura', 'summerNoon', 'autumnDusk', 'snowNight', 'halloween']) {
    await page.getByTestId(`preset-${id}`).click();
    await expect(page.getByTestId(`preset-${id}`)).toHaveClass(/\bon\b/);
    await page.waitForTimeout(400);
  }
  expect(await env()).toMatchObject({ timeOfDay: 'auto', season: 'autumn' });

  // hotkeys cycle time (E) and season (Y)
  await page.getByTestId('env-btn').click();
  await expect(page.getByTestId('env-panel')).toHaveCount(0);
  await page.keyboard.press('KeyE');
  await page.keyboard.press('KeyY');
  expect(await env()).toMatchObject({ timeOfDay: 'dawn', season: 'winter' });

  // the simulation keeps running and the draw-call budget holds
  const t0 = (await snap(page)).tick;
  await expect.poll(async () => (await snap(page)).tick, { timeout: 30_000 }).toBeGreaterThan(t0);
  const calls = await page.evaluate(() => (window as unknown as { __gs: GS }).__gs.renderer()?.drawCalls() ?? 0);
  expect(calls).toBeLessThanOrEqual(200);
  expect(w.errors).toEqual([]);
});
