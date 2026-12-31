import type { Page } from '@playwright/test';
import type { Card, StudySet } from '../../src/types';
import { expect, fixture, importPdf, overflowingElements, seed, test } from './helpers';

const makeSet = (id: string, title: string, pairs: [string, string][], more: Partial<Card> = {}): StudySet => ({
  id,
  title,
  description: '',
  createdAt: 1,
  updatedAt: 1,
  cards: pairs.map(([term, definition], i) => ({ id: `${id}_${i}`, term, definition, createdAt: 1, ...more })),
});

const ANIMALS: [string, string][] = Array.from({ length: 12 }, (_, i) => [`animal ${i}`, `meaning ${i}`]);

test.describe('Typing in a filtered list', () => {
  test('the sets filter keeps every letter, also in the middle of the text', async ({ page }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS), makeSet('b', 'Plants', ANIMALS)] });
    await page.goto('#/sets');
    const box = page.getByLabel('Filter study sets');
    await box.click();
    await page.keyboard.type('mals');
    await page.keyboard.press('Home');
    await page.keyboard.type('ani');
    await expect(box).toHaveValue('animals');
    await expect(page.getByTestId('set-card')).toHaveCount(1);
    await expect(page).toHaveURL(/\?q=animals$/);

    // A search from the top bar and the back button still set the box.
    await page.getByLabel('Search study sets').fill('plants');
    await page.getByRole('button', { name: 'See all results in My Study Sets' }).click();
    await expect(box).toHaveValue('plants');
    await page.goBack();
    await expect(box).toHaveValue('animals');
  });

  test('a row stays while its missing definition is typed under the Incomplete filter', async ({ page }) => {
    await importPdf(page);
    await page.getByTestId('entry-definition').first().fill('');
    await page.getByTestId('save-set').click();
    await expect(page.getByText(/missing a term or definition/)).toBeVisible();
    const rows = page.getByTestId('entry-row');
    const before = await rows.count();
    await page.getByTestId('entry-definition').first().click();
    await page.keyboard.type('Typed in full');
    await expect(page.getByTestId('entry-definition').first()).toHaveValue('Typed in full');
    await expect(rows).toHaveCount(before);
    // Choosing the filter again leaves out what is complete now.
    await page.getByRole('radio', { name: 'Incomplete' }).click();
    await expect(rows).toHaveCount(before - 1);
  });
});

test.describe('Edits are never lost', () => {
  test('an older open tab does not put its old copy of a set back', async ({ page, context }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets/a');
    await expect(page.getByTestId('card-row')).toHaveCount(12);

    const other = await context.newPage();
    await other.goto('#/sets/a/edit');
    await other.locator('#title').fill('Animals, edited');
    await other.getByTestId('save-editor').click();
    await expect(other.getByRole('heading', { name: 'Animals, edited' })).toBeVisible();

    await expect(page.getByRole('heading', { name: 'Animals, edited' })).toBeVisible();
    await page.getByRole('button', { name: 'Star animal 3' }).click();
    await expect(page.getByRole('button', { name: 'Unstar animal 3' })).toBeVisible();
    await other.reload();
    await expect(other.getByRole('heading', { name: 'Animals, edited' })).toBeVisible();
    await expect(other.getByRole('button', { name: 'Unstar animal 3' })).toBeVisible();
  });

  test('unsaved edits come back after leaving or a reload, until Save or Cancel', async ({ page }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS), makeSet('b', 'Plants', ANIMALS)] });
    await page.goto('#/sets/a/edit');
    const title = page.locator('#title');
    const firstTerm = page.locator('textarea[id^="term-"]').first();
    await title.fill('Animals, better');
    await firstTerm.fill('zebra');
    await page.getByRole('link', { name: 'Home' }).first().click();
    await expect(title).toHaveCount(0); // the address changes slightly before the screen does

    await page.goto('#/sets/a/edit');
    await expect(page.getByText('Your unsaved changes are back')).toBeVisible();
    await expect(title).toHaveValue('Animals, better');
    await expect(firstTerm).toHaveValue('zebra');

    // The next set gets its own fields, also when the address changes straight from one editor to the other.
    await page.evaluate(() => (location.hash = '#/sets/b/edit'));
    await expect(title).toHaveValue('Plants');

    page.on('dialog', (dialog) => void dialog.accept());
    await page.goto('#/sets/a/edit');
    await page.reload();
    await expect(title).toHaveValue('Animals, better');
    await page.getByRole('link', { name: 'Cancel' }).first().click();
    await expect(page.getByRole('heading', { name: 'Animals', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(title).toHaveValue('Animals');

    await title.fill('Animals, saved');
    await page.getByTestId('save-editor').click();
    await expect(page.getByRole('heading', { name: 'Animals, saved' })).toBeVisible();
    await page.getByRole('link', { name: 'Edit' }).click();
    await expect(title).toHaveValue('Animals, saved');
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('recall:edit')))).toEqual([]);
  });

  test('Save at the top says what is missing and goes there', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets/new');
    await page.getByTestId('save-editor').click();
    await expect(page.getByText('Not saved yet')).toBeInViewport();
    await expect(page.locator('#title')).toBeFocused();

    await page.goto('#/sets/a/edit');
    const meaning = page.locator('textarea[id^="def-"]').nth(9);
    await meaning.fill('');
    await page.getByTestId('save-editor').click();
    await expect(meaning).toBeFocused();
    await expect(meaning).toBeInViewport();
  });
});

const menu = async (page: Page, item: string) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: item }).click();
};

const importFile = async (page: Page, button: string, data: unknown) => {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  const buffer = Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
  await (await chooser).setFiles({ name: 'file.json', mimeType: 'application/json', buffer });
};

test.describe('Imports and their source PDF', () => {
  test('Cancel in the last step of an import stops it', async ({ page }) => {
    await page.goto('#/upload');
    // Hold the short pause before the terms are looked for, to have time to press Cancel.
    await page.evaluate(() => {
      const real = window.setTimeout;
      const hold = (run: () => void, ms?: number) => (ms === 30 ? (Object.assign(window, { goOn: run }), 0) : real(run, ms));
      window.setTimeout = hold as typeof window.setTimeout;
    });
    await page.getByTestId('file-input').setInputFiles(fixture('vocab-notes.pdf'));
    await expect(page.getByText('Detecting vocabulary')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.evaluate(() => (window as unknown as { goOn: () => void }).goOn());
    await page.waitForTimeout(500);
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await expect(page.getByText('Recent imports')).toHaveCount(0);
  });

  test('the source PDF stays with its set, and a copy does not claim it', async ({ page }) => {
    await importPdf(page);
    await page.locator('#set-title').fill('First');
    await page.getByTestId('save-set').click();
    await expect(page).toHaveURL(/#\/sets\/s_/);
    const first = page.url();
    const openPdf = page.getByRole('button', { name: 'Open PDF' });
    await expect(openPdf).toBeVisible();

    await menu(page, 'Duplicate');
    await expect(page.getByRole('heading', { name: 'First (copy)' })).toBeVisible();
    await expect(openPdf).toHaveCount(0);

    // A second set from the same import, deleted again.
    await page.goto('#/upload');
    await page.getByRole('link', { name: 'Open review' }).click();
    await page.locator('#set-title').fill('Second');
    await page.getByTestId('save-set').click();
    await expect(page.getByRole('heading', { name: 'Second' })).toBeVisible();
    await expect(openPdf).toBeVisible();
    await menu(page, 'Delete set');
    await expect(page.getByRole('dialog')).toContainText('11 cards and their study progress.');
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/sets$/);
    await page.goto(first);
    await expect(openPdf).toBeVisible();

    // Restoring a backup in the same browser.
    await page.goto('#/settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-all').click()]);
    const now = new Date();
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    expect(download.suggestedFilename()).toBe(`recall-backup-${today}.json`);
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('import-backup').click();
    await (await chooser).setFiles(await download.path());
    await page.getByTestId('import-merge').click();
    await expect(page.getByText('Imported 2 study sets')).toBeVisible();
    await page.goto(first);
    await expect(openPdf).toBeVisible();
  });

  test('the title typed on the review screen survives a reload', async ({ page }) => {
    await importPdf(page);
    await page.locator('#set-title').fill('My own title');
    await page.locator('#set-subject').fill('BIO 101');
    await expect(page.getByTestId('draft-status')).toHaveText('Draft saved');
    await page.reload();
    await expect(page.locator('#set-title')).toHaveValue('My own title');
    await expect(page.locator('#set-subject')).toHaveValue('BIO 101');
  });

  test('text pasted just before leaving the page is kept', async ({ page }) => {
    await page.goto('#/upload?mode=paste');
    await page.getByTestId('paste-input').fill('Osmosis: diffusion of water');
    await page.getByRole('link', { name: 'Home' }).first().click();
    await expect(page.getByTestId('paste-input')).toHaveCount(0);
    await page.goto('#/upload?mode=paste');
    await expect(page.getByTestId('paste-input')).toHaveValue('Osmosis: diffusion of water');
  });

  test('a file that repeats ids loses no set and no card', async ({ page }) => {
    const card = (id: string, term: string | number) => ({ id, term, definition: `${term} explained` });
    const file = [
      { id: 'x', title: 'One', cards: [card('1', 'a'), card('1', 'b'), card('2', 1945)] },
      { id: 'x', title: 'Two', cards: [card('1', 'c')] },
      { id: 'y', title: 'Three', cards: [card('2', 'd')] },
    ];
    await page.goto('#/sets');
    await importFile(page, 'Import JSON', file);
    await expect(page.getByText('Imported 3 study sets')).toBeVisible();
    await expect(page.getByTestId('set-card')).toHaveCount(3);
    await page.reload();
    await expect(page.getByTestId('set-card')).toHaveCount(3);
    await page.getByTestId('set-card').filter({ hasText: 'One' }).click();
    await expect(page.getByTestId('card-row')).toHaveCount(3);
    await expect(page.getByTestId('card-row').last()).toContainText('1945');

    // Each card has its own star, so none shares an id with a card of another set.
    await page.getByRole('button', { name: 'Star a' }).click();
    await expect(page.getByRole('radio', { name: 'Starred 1' })).toBeVisible();
  });
});

test.describe('Small things in the library', () => {
  test('the back button closes an open question', async ({ page }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets');
    await page.getByTestId('set-card').click();
    await menu(page, 'Delete set');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/sets$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('set-card')).toHaveCount(1);
  });

  test('a star keeps the shuffled order, and Unit 2 comes before Unit 10', async ({ page }) => {
    await seed(page, { sets: ['Unit 10', 'Unit 2', 'Unit 1'].map((title) => makeSet(title.replace(' ', ''), title, ANIMALS)) });
    await page.goto('#/sets');
    await page.getByLabel('Sort sets').selectOption('title');
    await expect(page.getByTestId('set-card').locator('h3')).toHaveText(['Unit 1', 'Unit 2', 'Unit 10']);

    await page.goto('#/sets/Unit2');
    await page.getByLabel('Sort cards').selectOption('shuffled');
    const terms = page.getByTestId('card-row').locator('p.font-medium');
    const order = await terms.allTextContents();
    await page.getByRole('button', { name: 'Star animal 5' }).click();
    await expect(page.getByRole('button', { name: 'Unstar animal 5' })).toBeVisible();
    expect(await terms.allTextContents()).toEqual(order);
    await page.getByRole('button', { name: 'Reshuffle' }).click();
    await expect.poll(() => terms.allTextContents()).not.toEqual(order);
  });

  test('recent imports leave room for the file name on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await importPdf(page);
    const title = 'The comparative anatomy of vertebrates and their ancestors, part two of three';
    await page.goto('#/upload');
    const name = page.getByRole('main').getByText('vocab-notes.pdf');
    const wide = async () => expect((await name.boundingBox())!.width).toBeGreaterThan(120);
    await expect(name).toBeVisible();
    await wide();
    await page.getByRole('link', { name: 'Continue review' }).click();
    await page.locator('#set-title').fill(title);
    await page.getByTestId('save-set').click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await page.goto('#/upload');
    await expect(page.getByText(`Saved to “${title}”`)).toBeVisible();
    await wide();
    expect(await overflowingElements(page)).toEqual([]);
  });

  test('Escape in the menu gives the focus back to its button', async ({ page }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets/a');
    const button = page.getByRole('button', { name: 'More actions' });
    await button.click();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('saving works again after the browser closed its storage', async ({ page, context }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets/a/edit');
    await page.locator('#title').fill('Animals, kept');
    const browser = await context.newCDPSession(page);
    await browser.send('Storage.clearDataForOrigin', { origin: new URL(page.url()).origin, storageTypes: 'indexeddb' });
    await page.getByTestId('save-editor').click();
    await expect(page.getByRole('heading', { name: 'Animals, kept' })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('card-row')).toHaveCount(12);
  });

  test('an action that cannot be saved says so', async ({ page }) => {
    await seed(page, { sets: [makeSet('a', 'Animals', ANIMALS)] });
    await page.goto('#/sets/a');
    await expect(page.getByTestId('card-row')).toHaveCount(12);
    await page.evaluate(() => {
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('disk full', 'QuotaExceededError');
      };
    });
    await menu(page, 'Duplicate');
    await expect(page.getByText('Could not duplicate the set')).toBeVisible();
    await page.getByRole('button', { name: 'Star animal 3' }).click();
    await expect(page.getByText('Could not save the star')).toBeVisible();
  });
});
