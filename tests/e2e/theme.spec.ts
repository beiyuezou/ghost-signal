import { expect, test } from '@playwright/test';
import { boot, watchConsole } from './helpers';

test('UI theme: Seoul glass by default, switch to retro CRT and back, persists across reloads', async ({ page }) => {
  const w = watchConsole(page);
  await boot(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'seoul');
  // the Seoul panels are rounded glass cards, the CRT ones are square
  const radius = () => page.getByTestId('level-level1').evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(await radius()).toBeGreaterThan(10);

  await page.getByTestId('menu-theme-crt').click();
  await expect(html).toHaveAttribute('data-theme', 'crt');
  expect(await radius()).toBe(0);
  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(html).toHaveAttribute('data-theme', 'crt');

  await page.getByTestId('open-settings').click();
  await page.getByTestId('theme-seoul').click();
  await expect(page.getByTestId('theme-seoul')).toHaveClass(/\bon\b/);
  await page.getByTestId('settings-close').click();
  await expect(html).toHaveAttribute('data-theme', 'seoul');
  expect(w.errors).toEqual([]);
});
