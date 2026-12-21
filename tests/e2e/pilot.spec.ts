import { expect, test, type Page } from '@playwright/test';
import { boot, watchConsole } from './helpers';

type Snap = {
  tick: number;
  status: string;
  pilot: { target: { kind: string; id: string } | null; input: { throttle: number } };
  units: { id: string; pos: { x: number; z: number }; home: { x: number; z: number }; speed: number }[];
  drones: { id: string; state: string; pos: { y: number } }[];
};
const snap = (page: Page): Promise<Snap> => page.evaluate(() => (window as unknown as { __gs: { store: { getState(): { snap: unknown } } } }).__gs.store.getState().snap as never);
const paused = (page: Page): Promise<boolean> => page.evaluate(() => (window as unknown as { __gs: { store: { getState(): { paused: boolean } } } }).__gs.store.getState().paused);

test('drive a rescue car with WASD, abort (pause) and resume, switch to a drone, hand back to AI (R23)', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const w = watchConsole(page);
  await boot(page, 'e2e=1&turbo=3');
  await page.getByTestId('start-level1').click();
  await expect(page.getByTestId('topbar')).toBeVisible();

  await page.getByTestId('pilot-btn').click();
  await expect(page.getByTestId('vehicle-picker')).toBeVisible();
  await page.getByTestId('pick-V-1').click();
  await expect(page.getByTestId('vehicle-picker')).toHaveCount(0);
  await expect(page.getByTestId('pilot-hud')).toBeVisible();
  await expect(page.getByTestId('pilot-name')).toContainText('V-1');

  await page.keyboard.down('KeyW');
  await expect.poll(async () => (await snap(page)).pilot.input.throttle, { timeout: 20_000 }).toBe(1);
  await expect
    .poll(async () => {
      const u = (await snap(page)).units.find((x) => x.id === 'V-1')!;
      return Math.hypot(u.pos.x - u.home.x, u.pos.z - u.home.z);
    }, { timeout: 60_000 })
    .toBeGreaterThan(2);
  await page.keyboard.up('KeyW');

  // 中止 = pause with a resume card
  await page.keyboard.press('Backspace');
  await expect(page.getByTestId('abort-overlay')).toBeVisible();
  expect(await paused(page)).toBe(true);
  const t0 = (await snap(page)).tick;
  await page.waitForTimeout(1200);
  expect((await snap(page)).tick).toBe(t0);
  await page.getByTestId('abort-resume').click();
  await expect(page.getByTestId('abort-overlay')).toHaveCount(0);
  await expect.poll(async () => (await snap(page)).tick, { timeout: 20_000 }).toBeGreaterThan(t0);

  // Tab cycles to the next vehicle; take a drone from the picker and climb
  await page.getByTestId('pilot-btn').click(); // releases the car
  await expect(page.getByTestId('pilot-hud')).toHaveCount(0);
  await page.getByTestId('pilot-btn').click();
  await page.getByTestId('pick-S-1').click();
  await expect(page.getByTestId('pilot-name')).toContainText('S-1');
  await expect.poll(async () => (await snap(page)).drones.find((d) => d.id === 'S-1')!.state, { timeout: 20_000 }).toBe('MANUAL');
  const y0 = (await snap(page)).drones.find((d) => d.id === 'S-1')!.pos.y;
  await page.getByTestId('pilot-up').dispatchEvent('pointerdown');
  await expect.poll(async () => (await snap(page)).drones.find((d) => d.id === 'S-1')!.pos.y, { timeout: 60_000 }).toBeGreaterThan(y0 + 3);
  await page.getByTestId('pilot-up').dispatchEvent('pointerup');

  await page.keyboard.press('KeyP');
  await expect(page.getByTestId('pilot-hud')).toHaveCount(0);
  await expect.poll(async () => (await snap(page)).drones.find((d) => d.id === 'S-1')!.state, { timeout: 20_000 }).not.toBe('MANUAL');
  expect(w.errors).toEqual([]);
});

test('mission mode starts behind the wheel with the goal in the top bar (R23)', async ({ page }) => {
  test.setTimeout(120_000);
  const w = watchConsole(page);
  await boot(page, 'e2e=1&turbo=2');
  await expect(page.getByTestId('missions')).toBeVisible();
  await page.getByTestId('start-missionVerify').click();
  await expect(page.getByTestId('pilot-hud')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('pilot-name')).toContainText('B-1');
  await expect(page.getByTestId('objective')).toContainText('0/3');
  expect(w.errors).toEqual([]);
});
