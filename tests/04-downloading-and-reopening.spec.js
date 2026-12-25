const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { openApp, fakeClaude, button, scan, list } = require('./helpers');

for (const [name, extension] of [['Download web page (.html)', 'html'], ['Download zip', 'zip']]) {
  test(`a shelf saved as .${extension} opens again after it is deleted here`, async ({ page }, info) => {
    await fakeClaude(page);
    await openApp(page);
    await scan(page);
    const saving = page.waitForEvent('download');
    await button(page, name).click();
    const file = await saving, copy = info.outputPath(`games.${extension}`);
    expect(file.suggestedFilename()).toBe(`games.${extension}`);
    await file.saveAs(copy);

    await page.getByRole('link', { name: '← All shelves' }).click();
    page.once('dialog', (ask) => ask.accept());
    await button(page, 'Delete games').click();
    await expect(page.getByRole('heading', { name: 'Shelves in this browser' })).toBeHidden();
    await page.getByLabel('Shelf file').setInputFiles({ name: 'notes.html', mimeType: 'text/html', buffer: Buffer.from('<p>Hello</p>') });
    await button(page, 'Open shelf').click();
    await expect(page.getByText(/^That file is not a shelf saved by Bookshelf\./)).toBeVisible();
    await page.getByLabel('Shelf file').setInputFiles(copy);
    await button(page, 'Open shelf').click();
    await expect(page.getByRole('heading', { name: 'games', exact: true })).toBeVisible();
    await expect(list(page)).toHaveCount(3);

    if (extension === 'html') { // the file also works by itself, without the app
      expect(fs.readFileSync(copy, 'utf8')).not.toContain('sk-ant');
      await page.goto(pathToFileURL(copy).href);
      await page.getByLabel('Find a book on this shelf').fill('moon');
      await expect(page.getByText('1 of 3 books match.')).toBeVisible();
    }
  });
}
