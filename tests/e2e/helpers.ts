import { expect, test as base, type Page } from '@playwright/test';

export { expect };

/**
 * The streak celebration opens over the first results screen of each day. Most tests are not
 * about it, so they start with it marked as already shown; streak tests opt back in with
 * `test.use({ showStreakCelebration: true })`.
 */
export const test = base.extend<{ showStreakCelebration: boolean }>({
  showStreakCelebration: [false, { option: true }],
  page: async ({ page, showStreakCelebration }, use) => {
    if (!showStreakCelebration) {
      await page.addInitScript(() => {
        const d = new Date();
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        try {
          localStorage.setItem('recall:streak-celebrated', JSON.stringify(key));
        } catch {
          /* storage blocked */
        }
      });
    }
    await use(page);
  },
});

export const fixture = (name: string) => `tests/fixtures/${name}`;

/** Upload a fixture PDF and wait for the extraction review screen. */
export async function importPdf(page: Page, file = 'vocab-notes.pdf') {
  await page.goto('#/upload');
  await page.getByTestId('file-input').setInputFiles(fixture(file));
  await expect(page).toHaveURL(/#\/upload\/imp_/);
  await expect(page.getByTestId('entry-row').first()).toBeVisible();
}

/** Import the study-guide fixture and save it as a set. Returns the set id. */
export async function createSetFromPdf(page: Page, title = 'Cell Biology'): Promise<string> {
  await importPdf(page);
  await page.locator('#set-title').fill(title);
  await page.getByTestId('save-set').click();
  await expect(page).toHaveURL(/#\/sets\/s_/);
  await expect(page.getByTestId('card-row')).toHaveCount(11);
  return page.url().split('/sets/')[1];
}

export const SPANISH: [string, string][] = [
  ['perro', 'dog'],
  ['gato', 'cat'],
  ['pájaro', 'bird'],
  ['caballo', 'horse'],
];

/** Create a set by hand through the editor. Returns the set id. */
export async function createManualSet(page: Page, title: string, pairs: [string, string][]): Promise<string> {
  await page.goto('#/sets/new');
  await page.locator('#title').fill(title);
  const terms = page.locator('textarea[id^="term-"]');
  for (let i = 3; i < pairs.length; i++) {
    await page.getByRole('button', { name: 'Add card' }).click();
    // "Add card" moves focus to the new row on the next frame; wait for it so the fills below
    // are not redirected into that row mid-typing.
    await expect(terms.nth(i)).toBeFocused();
  }
  const defs = page.locator('textarea[id^="def-"]');
  for (const [i, [term, def]] of pairs.entries()) {
    await terms.nth(i).fill(term);
    await defs.nth(i).fill(def);
  }
  await page.getByTestId('save-editor').click();
  await expect(page).toHaveURL(/#\/sets\/s_/);
  await expect(page.getByTestId('card-row')).toHaveCount(pairs.length);
  return page.url().split('/sets/')[1];
}

/** Collect uncaught errors and failed same-origin requests during a test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    if (r.url().startsWith('http://localhost')) errors.push(`requestfailed: ${r.url()}`);
  });
  return errors;
}

/**
 * Elements that stick out past the left or right edge of the screen, reported
 * where the overflow starts (not every descendant). The page clips sideways
 * overflow so phones cannot zoom out, which makes `scrollWidth` useless here;
 * this measures every element's box instead. Content inside a scrolling or
 * clipping box that itself fits (a wide table in a scroller) does not count.
 */
export async function overflowingElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const fits = (r: DOMRect) => r.right <= vw + 0.5 && r.left >= -0.5;
    const out: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || fits(r) || el.closest('.sr-only')) continue;
      let contained = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX) && fits(p.getBoundingClientRect())) {
          contained = true;
          break;
        }
      }
      if (contained) continue;
      if (el.parentElement && el.parentElement !== document.body && !fits(el.parentElement.getBoundingClientRect())) continue;
      const cls = String(el.getAttribute('class') ?? '').split(/\s+/).slice(0, 4).join('.');
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      out.push(`${el.tagName.toLowerCase()}.${cls} "${text}" spans ${Math.round(r.left)} to ${Math.round(r.right)} of ${vw}px`);
    }
    return out;
  });
}
