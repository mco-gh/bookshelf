const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, button, scan } = require('./helpers');

test('a shelf can be given a better name', async ({ page }) => {
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await page.getByLabel('Shelf name').fill('Living room');
  await button(page, 'Rename').click();
  await expect(page.getByText('Renamed.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Living room' })).toBeVisible();
  await expect(page).toHaveTitle('Living room · Bookshelf');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Living room' })).toBeVisible();
  await page.getByRole('link', { name: '← All shelves' }).click();
  await expect(page.getByRole('link', { name: 'Living room' })).toBeVisible();
});
