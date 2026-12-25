import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers';

const fits = (box: Locator) => box.evaluate((el) => el.scrollHeight <= el.clientHeight);
const height = (box: Locator) => box.evaluate((el) => (el as HTMLElement).offsetHeight);
const inlineHeight = (box: Locator) => box.evaluate((el) => (el as HTMLElement).style.height);

async function growsAndShrinks(page: Page) {
  await page.goto('#/sets/new');
  const box = page.locator('textarea[id^="def-"]').first();
  const oneRow = await height(box);
  for (const text of ['word '.repeat(60), 'a\nb\nc', 'trailing newlines\n\n', 'A'.repeat(200)]) {
    await box.fill(text);
    await expect.poll(() => fits(box), JSON.stringify(text)).toBe(true);
    expect(await height(box), JSON.stringify(text)).toBeGreaterThan(oneRow);
    await box.fill('');
    await expect.poll(() => height(box)).toBe(oneRow);
  }
}

test.describe('Text boxes that grow with their content', () => {
  test('fit typed text and shrink back to one row', async ({ page }) => {
    await growsAndShrinks(page);
  });

  test('are sized by CSS, so they still fit after the window narrows', async ({ page }) => {
    await page.goto('#/sets/new');
    const box = page.locator('textarea[id^="def-"]').first();
    await box.fill('word '.repeat(60));
    const wide = await height(box);
    await page.setViewportSize({ width: 800, height: 800 });
    await expect.poll(() => height(box)).toBeGreaterThan(wide);
    expect(await fits(box)).toBe(true);
    expect(await inlineHeight(box)).toBe('');
  });

  test.describe('in a browser without field-sizing', () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = ((...args: [string, string]) => args[0] !== 'field-sizing' && supports(...args)) as typeof CSS.supports;
      });
      // Chromium would still apply the rule itself, so switch it off as well.
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = 'textarea { field-sizing: fixed !important; }';
          document.head.append(style);
        });
      });
    });

    test('are still sized by script, growing and shrinking', async ({ page }) => {
      await growsAndShrinks(page);
      expect(await inlineHeight(page.locator('textarea[id^="def-"]').first())).not.toBe('');
    });
  });
});
