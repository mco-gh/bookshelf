const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, button, scan, list } = require('./helpers');

test.use({ serviceWorkers: 'allow' });

test('saved shelves can be browsed and downloaded without a network', async ({ page, context }) => {
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await page.evaluate(() => navigator.serviceWorker.ready); // the offline copy is saved
  await context.setOffline(true);
  await page.reload();
  await expect(list(page)).toHaveCount(3);
  await list(page).getByRole('button', { name: /^Blue Door/ }).click();
  await expect(page.getByRole('dialog').getByText('A book called Blue Door.')).toBeVisible();
  await page.keyboard.press('Escape');
  const saving = page.waitForEvent('download');
  await button(page, 'Download web page (.html)').click();
  expect((await saving).suggestedFilename()).toBe('games.html');
});
