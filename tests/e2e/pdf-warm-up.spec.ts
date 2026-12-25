import type { Page } from '@playwright/test';
import { expect, fixture, test } from './helpers';

// The library, the worker wrapper and the worker itself.
const READER = /\/assets\/pdf[.-][^/]*\.js$/;

function readerRequests(page: Page): string[] {
  const urls: string[] = [];
  page.context().on('request', (r) => {
    if (READER.test(r.url())) urls.push(r.url());
  });
  return urls;
}

async function chooseFile(page: Page) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('dropzone').click()]);
  await chooser.setFiles(fixture('vocab-notes.pdf'));
  await expect(page.getByTestId('entry-row').first()).toBeVisible();
}

test.describe('PDF reader warm-up', () => {
  // Listen from the start. Subscribing just before a key press can lose the race with the picker.
  test.beforeEach(({ page }) => {
    page.on('filechooser', () => {});
  });

  test('opening the Upload page or the paste tab does not download the PDF reader', async ({ page }) => {
    const requests = readerRequests(page);
    await page.goto('#/upload');
    await expect(page.getByTestId('dropzone')).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.goto('#/upload?mode=paste');
    await expect(page.getByTestId('dropzone')).toBeHidden();
    await page.reload();
    await page.waitForLoadState('networkidle');
    expect(requests).toEqual([]);
  });

  test('pointing at the dropzone starts one PDF reader, and the import reuses it', async ({ page }) => {
    const requests = readerRequests(page);
    let workers = 0;
    page.on('worker', () => workers++);
    await page.goto('#/upload');
    await page.getByTestId('dropzone').hover();
    await expect.poll(() => workers).toBe(1);
    await page.getByTestId('dropzone').focus();
    await chooseFile(page);
    expect(workers).toBe(1);
    expect(new Set(requests).size).toBe(requests.length);
  });

  test('a worker that fails to download during the warm-up is replaced on import', async ({ page }) => {
    const script = /\/assets\/pdf\.worker[^/]*\.js$/;
    // Block only the large worker script, not the small chunk that creates the worker.
    await page.context().route(script, async (route) => {
      const response = await route.fetch();
      if ((await response.body()).length > 100_000) await route.abort();
      else await route.fulfill({ response });
    });
    await page.goto('#/upload');
    const failed = page.context().waitForEvent('requestfailed', (r) => script.test(r.url()));
    await page.getByTestId('dropzone').hover();
    await failed;
    await page.context().unroute(script);
    await chooseFile(page);
  });
});
