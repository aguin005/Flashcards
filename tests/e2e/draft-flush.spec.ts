import type { Page } from '@playwright/test';
import { expect, importPdf, test } from './helpers';

interface Draft {
  updatedAt: number;
  savedSetId?: string;
  entries: { definition: string }[];
}

const draftId = (page: Page) => page.url().split('/upload/')[1];

const storedDraft = (page: Page, id: string) =>
  page.evaluate(
    (key) =>
      new Promise<Draft>((resolve, reject) => {
        const open = indexedDB.open('recall-study');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction('imports').objectStore('imports').get(key);
          get.onsuccess = () => {
            open.result.close();
            resolve(get.result as Draft);
          };
        };
      }),
    id,
  );

const storedDefinition = async (page: Page, id: string) => (await storedDraft(page, id)).entries[0].definition;

/** Stop the page's timers, so the delayed autosave cannot be what writes the draft. */
const freezeTimers = (page: Page) => page.clock.pauseAt(Date.now() + 60_000);

test.describe('Review draft autosave', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await importPdf(page);
  });

  const edit = (page: Page, text: string) => page.getByTestId('entry-definition').first().fill(text);

  test('draft edit is kept when leaving right after typing', async ({ page }) => {
    const id = draftId(page);
    await freezeTimers(page);
    await edit(page, 'Typed just before leaving.');
    await page.getByRole('main').getByRole('link', { name: 'Upload', exact: true }).click();
    await expect.poll(() => storedDefinition(page, id)).toBe('Typed just before leaving.');
    await page.goto(`#/upload/${id}`);
    await expect(page.getByTestId('entry-definition').first()).toHaveValue('Typed just before leaving.');
  });

  test('draft edit is written as soon as the tab is hidden', async ({ page }) => {
    await freezeTimers(page);
    await edit(page, 'Typed before switching apps.');
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(() => storedDefinition(page, draftId(page))).toBe('Typed before switching apps.');
  });

  test('draft edit is kept when moving straight to another draft', async ({ page }) => {
    const first = draftId(page);
    await importPdf(page);
    const second = draftId(page);
    await page.goto(`#/upload/${first}`);
    await expect(page.getByTestId('entry-definition').first()).toBeVisible();
    await freezeTimers(page);
    await edit(page, 'Typed before changing drafts.');
    await page.evaluate((id) => (location.hash = `#/upload/${id}`), second);
    await expect.poll(() => storedDefinition(page, first)).toBe('Typed before changing drafts.');
  });

  test('draft stays marked as saved when Save is clicked right after an edit', async ({ page }) => {
    const id = draftId(page);
    await freezeTimers(page);
    await edit(page, 'Typed just before saving.');
    await page.getByTestId('save-set').click();
    await expect(page).toHaveURL(/#\/sets\/s_/);
    await page.goto('#/upload');
    await expect(page.getByRole('link', { name: 'Open review' })).toBeVisible();
    await expect(page.getByText('Not saved yet')).toHaveCount(0);
    expect((await storedDraft(page, id)).savedSetId).toBeTruthy();
  });

  test('draft edit survives a failed Save', async ({ page }) => {
    const id = draftId(page);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'sets') throw new Error('disk full');
        return put.apply(this, args);
      };
    });
    await freezeTimers(page);
    await edit(page, 'Typed before a failed save.');
    await page.getByTestId('save-set').click();
    await expect(page.getByText('Could not save the study set')).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Upload', exact: true }).click();
    await expect.poll(() => storedDefinition(page, id)).toBe('Typed before a failed save.');
  });
});
