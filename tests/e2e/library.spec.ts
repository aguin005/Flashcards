import type { Card, StudySet } from '../../src/types';
import { expect, importPdf, seed, test } from './helpers';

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
    await expect(page).toHaveURL(/#\/$/);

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
