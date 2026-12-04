import { expect, test } from '@playwright/test';
import { boot } from './helpers';

/** 5.15 performance script: 60 s of level 3, record average FPS and draw calls (R16.1). */
test('level 3 for 60 s: draw calls ≤ 200, report FPS', async ({ page }) => {
  test.setTimeout(150_000);
  await boot(page, 'e2e=1&turbo=6');
  await page.evaluate(() => {
    const gs = (window as unknown as { __gs: { store: { getState(): { set(p: unknown): void; progress: { unlocked: string[] } } } } }).__gs;
    const st = gs.store.getState();
    st.set({ progress: { ...st.progress, unlocked: [...st.progress.unlocked, 'level2', 'level3'] } });
  });
  await page.getByTestId('start-level3').click();
  await expect(page.getByTestId('topbar')).toBeVisible();
  const samples: { fps: number; calls: number }[] = [];
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(5000);
    samples.push(
      await page.evaluate(
        () =>
          new Promise<{ fps: number; calls: number }>((res) => {
            const gs = (window as unknown as { __gs: { renderer(): { drawCalls(): number } | null } }).__gs;
            let n = 0;
            const t0 = performance.now();
            const f = () => {
              n++;
              if (performance.now() - t0 < 1000) requestAnimationFrame(f);
              else res({ fps: n / ((performance.now() - t0) / 1000), calls: gs.renderer()?.drawCalls() ?? 0 });
            };
            requestAnimationFrame(f);
          }),
      ),
    );
  }
  const avgFps = samples.reduce((a, s) => a + s.fps, 0) / samples.length;
  const maxCalls = Math.max(...samples.map((s) => s.calls));
  console.log(`level3 60s: avg FPS ${avgFps.toFixed(1)} (software WebGL in CI), max draw calls ${maxCalls}`);
  expect(maxCalls).toBeGreaterThan(0);
  expect(maxCalls).toBeLessThanOrEqual(200);
});
