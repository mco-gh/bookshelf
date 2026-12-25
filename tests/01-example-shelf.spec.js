const { test, expect } = require('@playwright/test');
const { openApp, button } = require('./helpers');

test('the example shelf shows what a scan gives you', async ({ page }) => {
  await openApp(page, { found: [{ key: '/works/OL1W', first_publish_year: 1988 }] });
  const book = page.getByRole('button', { name: /^100 Endgames You Must Know/ });
  await book.hover();
  await expect(page.getByText('100 Endgames You Must Know').filter({ visible: true })).toBeVisible();
  await book.click();
  const details = page.getByRole('dialog', { name: '100 Endgames You Must Know' });
  await expect(details.getByText('by Jesus de la Villa')).toBeVisible();
  await expect(details.getByText('Chess · First published 1988')).toBeVisible();
  await expect(details.getByRole('link', { name: 'Open Library' })).toHaveAttribute('href', 'https://openlibrary.org/works/OL1W');
  await expect(details.getByRole('link', { name: 'Libraries (WorldCat)' })).toHaveAttribute('href', /q=100%20Endgames/);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(details).toBeHidden();
});
