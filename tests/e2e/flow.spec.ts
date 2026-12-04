import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { boot, snap, watchConsole } from './helpers';

test.describe.configure({ mode: 'serial' });

test('R17.1 first launch shows the photosensitivity warning; mobile and no-WebGL fallbacks', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('photo-warning')).toBeVisible();
  await page.getByTestId('photo-reduce').click();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(page.locator('body')).toHaveClass(/reduce-flash/);
  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible(); // warning acknowledged & persisted
  await page.goto('/?force=mobile');
  await expect(page.getByTestId('mobile-block')).toContainText('桌面浏览器');
  await page.goto('/?force=nowebgl');
  await expect(page.getByTestId('no-webgl')).toBeVisible();
});

test('R19 tutorial: radar → thermal → accept plan → rescue → black box', async ({ page }) => {
  const w = watchConsole(page);
  await boot(page, 'e2e=1&turbo=4');
  await page.getByTestId('start-tutorial').click();
  await expect(page.getByTestId('tutorial')).toBeVisible();
  await expect(page.getByText('模拟演练').first()).toBeVisible();
  // step 1: wait for the first detection, then click it on the radar
  await expect.poll(async () => (await snap(page)).signals.some((s) => s.firstSeen >= 0), { timeout: 60_000 }).toBe(true);
  const s = await snap(page);
  const sig = s.signals.find((x) => x.firstSeen >= 0)!;
  const box = (await page.getByTestId('radar-canvas').boundingBox())!;
  const W = s.city.size * 10;
  const b = s.city.base;
  const maxR = Math.max(Math.hypot(b.x, b.z), Math.hypot(W - b.x, b.z), Math.hypot(b.x, W - b.z), Math.hypot(W - b.x, W - b.z));
  const R = box.width / 2 - 6;
  await page.mouse.click(box.x + box.width / 2 + ((sig.pos.x - b.x) / maxR) * R, box.y + box.height / 2 + ((sig.pos.z - b.z) / maxR) * R);
  await expect(page.getByTestId('tutorial-text')).toContainText('热成像');
  // step 2: thermal scan via the signal card
  await page.getByTestId(`signal-${sig.id}`).click();
  await page.getByTestId('scan-btn').click();
  await expect(page.getByTestId('tutorial-text')).toContainText('确认方案', { timeout: 30_000 });
  // step 3: accept CREW plan
  await expect(page.getByTestId('plan-panel')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('accept-plan').click();
  // step 4: speed up until the first rescue
  await page.getByTestId('speed-4').click();
  await expect(page.getByTestId('tutorial-text')).toContainText('黑匣子', { timeout: 150_000 });
  // step 5: open the black box
  await page.keyboard.press('KeyB');
  await expect(page.getByTestId('tutorial-done')).toBeVisible();
  await expect(page.getByTestId('bb-term')).toContainText('救出');
  expect(w.errors).toEqual([]);
});

test('Level 1 to debrief, export the black box, import it and verify the replay (R12.5, R13)', async ({ page }) => {
  const w = watchConsole(page);
  await boot(page, 'e2e=1&turbo=150');
  await page.getByTestId('start-level1').click();
  await expect(page.getByTestId('topbar')).toBeVisible();
  // player interaction mid-game is recorded and must replay identically
  await page.getByTestId('mode-manual').click();
  await page.waitForTimeout(300);
  await page.getByTestId('mode-auto').click();
  await expect(page.getByTestId('results')).toBeVisible({ timeout: 170_000 });
  await expect(page.getByTestId('result-title')).toBeVisible();
  await expect(page.getByTestId('final-score')).not.toBeEmpty();
  await expect(page.getByTestId('moments')).toBeVisible();
  await expect(page.getByTestId('retry-seed')).toBeVisible();
  const finalScore = (await page.getByTestId('final-score').textContent())!.trim();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-replay').click()]);
  const file = await dl.path();
  const json = JSON.parse(await readFile(file, 'utf8')) as { format: string; events: unknown[]; finalScore: number };
  expect(json.format).toBe('ghost-signal-replay');
  expect(String(json.finalScore)).toBe(finalScore);
  expect(json.events.length).toBeGreaterThan(50);

  await page.getByTestId('results-menu').click();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await page.getByTestId('import-file').setInputFiles(file);
  await expect(page.getByText('回放校验通过')).toBeVisible({ timeout: 120_000 });
  await page.getByTestId('show-results').click();
  await expect(page.getByTestId('final-score')).toHaveText(finalScore);
  expect(w.errors).toEqual([]);
});

test('R14.3 settings persist across reloads; R17.1 reduce flashing removes flashing effects', async ({ page }) => {
  await boot(page);
  await page.getByTestId('open-settings').click();
  await page.getByTestId('quality-low').click();
  await page.getByTestId('lang-en').click();
  const flash = page.getByTestId('reduce-flashing');
  if (!(await flash.isChecked())) await flash.check();
  await page.getByTestId('settings-close').click();
  await expect(page.locator('body')).toHaveClass(/reduce-flash/);
  await expect(page.locator('.crt-overlay')).not.toHaveClass(/flicker/);
  await expect(page.locator('.logo')).not.toHaveClass(/glitch/);
  await page.reload();
  await expect(page.getByTestId('start-level1')).toContainText('Deploy');
  await page.getByTestId('open-settings').click();
  await expect(page.getByTestId('quality-low')).toHaveClass(/on/);
  await expect(page.getByTestId('reduce-flashing')).toBeChecked();
  // rebind pause to P
  await page.getByTestId('bind-pause').click();
  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('bind-pause')).toHaveText('P');
});
