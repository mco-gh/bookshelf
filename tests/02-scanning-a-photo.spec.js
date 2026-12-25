const { test, expect } = require('@playwright/test');
const { PHOTO, spine, openApp, fakeClaude, button, scan, list } = require('./helpers');

test('scan a photo with your own key, and get a shelf', async ({ page }) => {
  const keys = await fakeClaude(page, { corrections: [{ number: 3, action: 'fix', reason: 'misread', spine: spine('Paper Sun', 'Ben Ode', 0.7) }] });
  await openApp(page);
  await page.getByLabel('Bookshelf photo').setInputFiles(PHOTO);
  await button(page, 'Scan bookshelf').click();
  await expect(page.getByText('Add your Anthropic API key above first. Scanning uses your own key.')).toBeVisible();
  await scan(page);
  expect(new Set(keys)).toEqual(new Set(['sk-ant-right']));
  // The second look corrected the third book. The unnamed one is kept, to be named by hand.
  await expect(list(page)).toHaveText(['Blue DoorAna Lima', 'Unidentified book', 'Paper SunBen Ode']);
  await expect(page.getByText(/^3 books, 1 not identified\./)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Photo of the bookshelf “games”' })).toBeVisible();

  await page.getByRole('link', { name: '← All shelves' }).click();
  await page.reload();
  await page.getByRole('link', { name: 'games' }).click();
  await expect(list(page)).toHaveCount(3);
});

test('a key that is refused is explained, and nothing is saved', async ({ page }) => {
  await fakeClaude(page);
  await openApp(page);
  await page.getByLabel('Anthropic API key').fill('sk-ant-wrong');
  await button(page, 'Save key').click();
  await expect(page.getByText('A key ending in …rong is saved until you close this tab.')).toBeVisible();
  await page.getByLabel('Bookshelf photo').setInputFiles(PHOTO);
  await button(page, 'Scan bookshelf').click();
  await expect(page.getByText(/^Anthropic did not accept that API key\./)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Shelves in this browser' })).toBeHidden();
  await button(page, 'Remove key').click();
  await expect(page.getByText('No key saved yet.')).toBeVisible();
});
