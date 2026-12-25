const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, fakeGoogle, button, scan } = require('./helpers');

test('each way sharing can fail is explained, and it can be tried again', async ({ page }) => {
  const google = await fakeGoogle(page);
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await button(page, 'Share a link').click();
  for (const [trouble, words] of [
    ['refused', 'Google didn’t give Bookshelf permission, so nothing was changed.'],
    ['popup', 'Your browser blocked Google’s sign-in window.'],
    ['offline', 'Could not reach Google.'],
    ['full', 'Your Google Drive is full.'],
    ['public', 'Your Google account doesn’t allow public links'],
  ]) {
    google.trouble = trouble;
    await button(page, 'Continue with Google').click();
    await expect(page.getByText(words)).toBeVisible();
    expect(google.files.size, 'no file is left behind').toBe(0);
  }
  google.trouble = '';
  await button(page, 'Continue with Google').click();
  await expect(page.getByText('Your link is ready.')).toBeVisible();
  await expect(page.getByText('Your Google account doesn’t allow public links')).toBeHidden();
});
