const { test, expect } = require('@playwright/test');
const { openApp, fakeClaude, fakeGoogle, answerDrive, button, scan, list } = require('./helpers');

test('a link shows the shelf to anyone, until you stop sharing', async ({ page, browser }) => {
  const google = await fakeGoogle(page);
  google.trouble = 'blocked'; // Google often refuses plain downloads; links mustn't need them
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await button(page, 'Share a link').click();
  await expect(page.getByText(/^Bookshelf will save a copy of this shelf, photo included, in your own Google Drive\./)).toBeVisible();
  expect(google.files.size).toBe(0); // nothing leaves before you agree
  await button(page, 'Continue with Google').click();
  await expect(page.getByText('Your link is ready.')).toBeVisible();
  const link = await page.getByLabel('Link to this shelf').inputValue();

  const friend = await (await browser.newContext()).newPage();
  await answerDrive(friend, google);
  await openApp(friend, { at: link });
  await expect(friend.getByRole('heading', { name: 'games', exact: true })).toBeVisible();
  await expect(list(friend)).toHaveCount(3);
  await expect.poll(() => friend.getByRole('img', { name: /^Photo of the bookshelf/ }).filter({ visible: true }).evaluate((photo) => photo.naturalWidth)).toBeGreaterThan(0);
  await expect(friend.getByRole('heading', { name: 'Keep this shelf' })).toBeHidden(); // it isn't theirs
  await list(friend).getByRole('button', { name: /^Blue Door/ }).click();
  await expect(friend.getByRole('dialog', { name: 'Blue Door' }).getByText('A book called Blue Door.')).toBeVisible();
  await expect(friend.getByText('Fix this entry').filter({ visible: true })).toHaveCount(0);

  // A change shows after the link is updated, at the same address.
  await page.getByLabel('Shelf name').fill('My novels');
  await button(page, 'Rename').click();
  await button(page, 'Update link').click();
  await expect(page.getByText('The link now shows this version of the shelf.')).toBeVisible();
  expect(await page.getByLabel('Link to this shelf').inputValue()).toBe(link);
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'My novels' })).toBeVisible();

  page.once('dialog', (ask) => ask.accept());
  await button(page, 'Stop sharing').click();
  await expect(page.getByText('The link no longer works, and the copy in your Google Drive is gone.')).toBeVisible();
  expect(google.files.size, 'nothing is left in Drive').toBe(0);
  await friend.reload();
  await expect(friend.getByText(/^This shelf isn’t being shared any more/)).toBeVisible();
  await expect(list(page)).toHaveCount(3); // it stays in this browser
  await friend.context().close();
});

test('a link from before folders still opens, says when Google refuses it, and is repaired by updating it', async ({ page, browser }) => {
  const google = await fakeGoogle(page);
  await fakeClaude(page);
  await openApp(page);
  await scan(page);
  await button(page, 'Share a link').click();
  await button(page, 'Continue with Google').click();
  await expect(page.getByText('Your link is ready.')).toBeVisible();
  const link = await page.getByLabel('Link to this shelf').inputValue();

  // Put what an old link led to at the same address: one public file, with the photo inside.
  const id = link.split('/').pop();
  const inside = (type) => [...google.files.values()].find((file) => file.parents && file.mimeType.startsWith(type)).data;
  const shelf = JSON.parse(inside('application/vnd.google-apps.document'));
  shelf.image = `data:image/jpeg;base64,${inside('image/').toString('base64')}`;
  google.files.clear();
  google.files.set(id, { name: 'games (Bookshelf).json', mimeType: 'application/json', public: true, data: JSON.stringify(shelf) });

  const friend = await (await browser.newContext()).newPage();
  await answerDrive(friend, google);
  await openApp(friend, { at: link });
  await expect(list(friend)).toHaveCount(3);

  google.trouble = 'blocked';
  await friend.reload();
  await expect(friend.getByText(/^Google refused to hand over this shelf\. .*“Update link”/)).toBeVisible();

  await button(page, 'Update link').click();
  await expect(page.getByText('The link now shows this version of the shelf.')).toBeVisible();
  expect(await page.getByLabel('Link to this shelf').inputValue()).toBe(link);
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'games', exact: true })).toBeVisible();
  await expect(list(friend)).toHaveCount(3);

  // Updating again uses the same folder, and stopping removes the folder and the old file.
  const saved = google.files.size;
  await page.getByLabel('Shelf name').fill('My novels');
  await button(page, 'Rename').click();
  await button(page, 'Update link').click();
  await expect(page.getByText('The link now shows this version of the shelf.')).toBeVisible();
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'My novels' })).toBeVisible();
  expect(google.files.size).toBe(saved);
  page.once('dialog', (ask) => ask.accept());
  await button(page, 'Stop sharing').click();
  await expect(page.getByText('The link no longer works, and the copy in your Google Drive is gone.')).toBeVisible();
  expect(google.files.size).toBe(0);
  await friend.context().close();
});
