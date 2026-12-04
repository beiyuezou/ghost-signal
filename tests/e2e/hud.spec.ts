import { expect, test } from '@playwright/test';
import { boot, snap, watchConsole } from './helpers';

for (const vp of [
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
]) {
  test(`HUD layout and controls at ${vp.width}×${vp.height} (R14.1, R8)`, async ({ page }) => {
    await page.setViewportSize(vp);
    const w = watchConsole(page);
    await boot(page, 'e2e=1&turbo=4');
    await page.getByTestId('start-level2').or(page.getByTestId('start-level1')).first().click();
    for (const id of ['topbar', 'signal-list', 'fleet', 'radar', 'blackbox']) await expect(page.getByTestId(id)).toBeVisible();
    // regions: left list, right fleet + radar top-right, bottom black box
    const list = (await page.getByTestId('signal-list').boundingBox())!;
    const fleet = (await page.getByTestId('fleet').boundingBox())!;
    const radar = (await page.getByTestId('radar').boundingBox())!;
    const bb = (await page.getByTestId('blackbox').boundingBox())!;
    expect(list.x).toBeLessThan(vp.width * 0.3);
    expect(fleet.x).toBeGreaterThan(vp.width * 0.65);
    expect(radar.y).toBeLessThan(fleet.y);
    expect(bb.y + bb.height).toBeGreaterThan(vp.height * 0.9);
    // pause / speed / mode
    await page.keyboard.press('Space');
    await expect(page.locator('.paused-tag')).toBeVisible();
    const t0 = (await snap(page)).tick;
    await page.waitForTimeout(1500);
    expect((await snap(page)).tick).toBe(t0);
    await page.getByTestId('mode-manual').click(); // orders accepted while paused (queued)
    await page.keyboard.press('Space');
    await expect.poll(async () => (await snap(page)).tick, { timeout: 20_000 }).toBeGreaterThan(t0);
    await page.getByTestId('speed-4').click();
    // drone details + follow
    await page.getByTestId('drone-S-1').click();
    await expect(page.getByTestId('inspector')).toContainText('S-1');
    await page.keyboard.press('KeyF');
    // black box filter
    await page.getByTestId('bb-src-WORLD').click();
    await expect(page.getByTestId('bb-term')).not.toContainText('DISPATCHER');
    await page.screenshot({ path: `test-results/hud-${vp.width}x${vp.height}.png` });
    // pause menu
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pause-menu')).toBeVisible();
    await page.getByTestId('to-menu').click();
    await expect(page.getByTestId('main-menu')).toBeVisible();
    expect(w.errors).toEqual([]);
  });
}
