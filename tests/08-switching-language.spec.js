const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, button, scan, list } = require('./helpers');

test('the page and the open shelf change language', async ({ page }) => {
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await button(page, 'Settings').click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('Français');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Renommer')).toBeVisible();
  await expect(page.getByText('Blue Door').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Unidentified book').filter({ visible: true })).toHaveCount(0);
  await page.reload();
  await expect(button(page, 'Renommer')).toBeVisible();
});
