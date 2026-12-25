const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, button, scan, list } = require('./helpers');

test('search the shelf, name a book it missed, and remove a wrong one', async ({ page }) => {
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  const search = page.getByLabel('Find a book on this shelf');
  await search.fill('ana');
  await expect(page.getByText('1 of 3 books match.')).toBeVisible();
  await expect(list(page).filter({ visible: true })).toHaveText(['Blue DoorAna Lima']);
  await search.fill('');

  await list(page).getByRole('button', { name: 'Unidentified book' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Text read from it: “SL W TR IN”.')).toBeVisible();
  await dialog.getByLabel('Title').fill('Slow Train');
  await dialog.getByLabel('Author').fill('Cy Park');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('Saved.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await list(page).getByRole('button', { name: /^Paper Moon/ }).click();
  await dialog.getByText('Fix this entry').click();
  page.once('dialog', (ask) => ask.accept());
  await dialog.getByRole('button', { name: 'Remove this outline' }).click();
  await expect(list(page)).toHaveText(['Blue DoorAna Lima', 'Slow TrainCy Park']);
  await page.reload();
  await expect(list(page)).toHaveText(['Blue DoorAna Lima', 'Slow TrainCy Park']);
});
