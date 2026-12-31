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
