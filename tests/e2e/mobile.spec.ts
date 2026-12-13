import { writeFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { createManualSet, expect, importPdf, overflowingElements, SPANISH, test, watchErrors } from './helpers';

test.describe('Mobile layout', () => {
  test('bottom navigation works and pages do not scroll sideways', async ({ page }) => {
    const errors = watchErrors(page);
    const setId = await createManualSet(page, 'Spanish', SPANISH);
    const nav = page.getByRole('navigation', { name: 'Main' }).last();
    for (const [label, heading] of [
      ['Sets', 'My Study Sets'],
      ['Upload', 'Upload PDF'],
      ['Review', 'Review Due'],
      ['Progress', 'Progress'],
    ]) {
      await nav.getByRole('link', { name: label }).click();
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      expect(await overflowingElements(page), `${heading} overflows horizontally`).toEqual([]);
    }

    for (const mode of ['flashcards', 'quiz', 'written', 'match']) {
      await page.goto(`#/study/${mode}?set=${setId}`);
      await page.waitForLoadState('networkidle');
      expect(await overflowingElements(page), `${mode} overflows horizontally`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

  test('the streak chip and streak screens fit a phone', async ({ page }) => {
    const errors = watchErrors(page);
    await createManualSet(page, 'Spanish', SPANISH);
    await page.goto('#/');
    await expect(page.getByTestId('streak-card')).toBeVisible();
    for (const path of ['#/', '#/streak']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      expect(await overflowingElements(page), `${path} overflows horizontally`).toEqual([]);
    }
    await page.goto('#/');
    await page.getByTestId('streak-chip').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Streak' })).toBeVisible();
    const chip = await page.getByTestId('streak-chip').boundingBox();
    expect(chip!.height).toBeGreaterThanOrEqual(40);
    expect(errors).toEqual([]);
  });

  test('flashcards: tap to flip, swipe right for know it, swipe left for still learning', async ({ page }) => {
    const setId = await createManualSet(page, 'Spanish', SPANISH);
    await page.goto(`#/study/flashcards?set=${setId}`);
    const card = page.getByTestId('flashcard');
    const progress = page.getByTestId('flashcard-progress');
    await expect(progress).toHaveText('1 of 4');
    await expect(page.getByText('Swipe right if you know it')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Keyboard shortcuts' })).toBeHidden();

    await card.tap();
    await expect(card).toHaveAttribute('data-flipped', 'true');

    const box = (await page.getByTestId('flashcard-swipe').boundingBox())!;
    const swipe = async (dx: number, dy = 0) => {
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(x + (dx * i) / 12, y + (dy * i) / 12);
      await page.mouse.up();
    };

    await swipe(40); // too short: snaps back, nothing is marked, the card does not flip
    await expect(progress).toHaveText('1 of 4');
    await expect(card).toHaveAttribute('data-flipped', 'true');

    await swipe(180);
    await expect(progress).toHaveText('2 of 4');
    await swipe(-180);
    await expect(progress).toHaveText('3 of 4');
    await expect(page.getByText('1 learning')).toBeVisible();
    await expect(page.getByText('1 known')).toBeVisible();

    await swipe(0, 150); // vertical drags scroll the page instead
    await expect(progress).toHaveText('3 of 4');
  });

  test('text fields are at least 16px so phones do not zoom in, and the review page has a sticky save bar', async ({ page }) => {
    const smallFields = async () =>
      page.evaluate(() =>
        [...document.querySelectorAll('input:not([type=checkbox]):not([type=file]), textarea, select')]
          .filter((el) => (el as HTMLElement).offsetParent !== null && parseFloat(getComputedStyle(el).fontSize) < 16)
          .map((el) => el.id || el.getAttribute('aria-label') || el.tagName),
      );

    await page.goto('#/upload?mode=paste');
    await expect(page.getByTestId('paste-input')).toBeVisible();
    expect(await smallFields()).toEqual([]);

    await importPdf(page);
    expect(await smallFields()).toEqual([]);
    await page.evaluate(() => window.scrollTo(0, 1500));
    const sticky = page.getByTestId('save-set-sticky');
    await expect(sticky).toBeVisible();
    await sticky.tap();
    await expect(page).toHaveURL(/#\/sets\/s_/);

    // Toasts sit at the top on phones, clear of the bottom navigation and study buttons.
    const toast = page.getByText('Saved 11 cards');
    await expect(toast).toBeVisible();
    const box = (await toast.boundingBox())!;
    expect(box.y).toBeLessThan(200);
  });

  test('the app is installable: manifest and icons load from the subpath', async ({ page, request }) => {
    await page.goto('#/settings');
    await expect(page.getByRole('heading', { name: 'Install on your phone' })).toBeVisible();
    const href = await page.locator('link[rel=manifest]').getAttribute('href');
    expect(href).toBe('/Flashcards/manifest.webmanifest');
    const manifest = await (await request.get(href!)).json();
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) {
      const res = await request.get(new URL(icon.src, `http://localhost:4173${href}`).toString());
      expect(res.status(), icon.src).toBe(200);
    }
    const apple = await page.locator('link[rel=apple-touch-icon]').getAttribute('href');
    expect((await request.get(apple!)).status()).toBe(200);
  });
});

const LONG_WORD = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
const LONG_LINK = 'https://example.com/a/very/long/link/without/any/spaces/that/would/stretch/the/page';

/** A library with the kind of content that used to push pages wider than the phone. */
async function seedLongContent(page: Page, path: string) {
  const now = Date.now();
  const day = 86_400_000;
  const cards = Array.from({ length: 8 }, (_, i) => ({
    id: `c_fit${i}`,
    term: i === 0 ? LONG_WORD : i === 1 ? `${LONG_WORD}-and-more-hyphenated-words` : `Term number ${i}`,
    definition: i === 0 ? 'A lung disease caused by inhaling very fine silica dust.' : i === 2 ? LONG_LINK : `Definition ${i}, long enough to wrap onto a second line on a phone.`,
    example: i === 3 ? `${LONG_WORD}${LONG_WORD}` : undefined,
    createdAt: now - 20 * day,
  }));
  const set = {
    id: 's_fit',
    title: 'Introduction to Organic Chemistry: Functional Groups, Nomenclature and Reaction Mechanisms',
    description: `Covers ${LONG_WORD} and ${LONG_LINK}.`,
    subject: 'CHEM-2401-ORGANIC-CHEMISTRY-LAB',
    createdAt: now - 20 * day,
    updatedAt: now - day,
    cards,
  };
  const progress = cards.map((c, i) => ({
    cardId: c.id,
    setId: 's_fit',
    box: (i % 4) + 1,
    reviews: 4,
    correct: 2,
    incorrect: 2,
    streak: 0,
    lastReviewedAt: now - 2 * day,
    nextReviewAt: i % 2 ? now - day : now + day,
    lastResult: 'incorrect',
  }));
  const sessions = Array.from({ length: 6 }, (_, i) => ({
    id: `ses_fit${i}`,
    setIds: ['s_fit'],
    mode: (['flashcards', 'quiz', 'written', 'matching'] as const)[i % 4],
    isReview: i % 2 === 0,
    startedAt: now - i * day - 3_600_000,
    endedAt: now - i * day - 3_000_000,
    total: 8,
    correct: 5,
    incorrect: 3,
    cardsStudied: 8,
  }));
  writeFileSync(path, JSON.stringify({ format: 'recall-study-backup', version: 1, exportedAt: new Date().toISOString(), sets: [set], progress, sessions }));
  await page.goto('#/settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-backup').click();
  await (await chooser).setFiles(path);
  await page.getByTestId('import-merge').click();
  await expect(page.getByText('Imported 1 study set')).toBeVisible();
}

/** Widths of the boxes, rounded, so equal-share layouts can be compared. */
async function widths(locator: Locator): Promise<number[]> {
  return locator.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
}

test.describe('Phone fit with long content', () => {
  test.use({ viewport: { width: 320, height: 740 } });

  test('every screen fits a 320px phone, even with long words and links', async ({ page }, testInfo) => {
    const errors = watchErrors(page);
    await seedLongContent(page, testInfo.outputPath('library.json'));
    const h1 = (name: string | RegExp) => page.getByRole('heading', { level: 1, name });
    const screens: [string, Locator][] = [
      ['#/', page.getByTestId('streak-card')],
      ['#/sets', h1('My Study Sets')],
      ['#/sets/s_fit', h1(/Organic Chemistry/)],
      ['#/sets/s_fit/edit', page.locator('#title')],
      ['#/upload', h1('Upload PDF')],
      ['#/review', page.getByTestId('due-card').first()],
      ['#/progress', page.getByTestId('missed-table')],
      ['#/streak', h1('Streak')],
      ['#/settings', h1('Settings')],
      ['#/study/flashcards?set=s_fit', page.getByTestId('flashcard')],
      ['#/study/quiz?set=s_fit', page.getByTestId('start-quiz')],
      ['#/study/written?set=s_fit', page.getByRole('heading', { name: 'Written recall' })],
      ['#/study/match?set=s_fit', page.getByRole('heading', { name: 'Match', exact: true })],
    ];
    for (const [route, ready] of screens) {
      await page.goto(route);
      await expect(ready).toBeVisible();
      expect(await overflowingElements(page), `${route} is wider than the phone`).toEqual([]);
    }

    // Pasting a long word keeps the paste screen in bounds and Continue tappable.
    await page.goto('#/upload?mode=paste');
    await page.getByTestId('paste-input').fill(`${LONG_WORD}: ${LONG_WORD}${LONG_WORD}\nLink - ${LONG_LINK}\nOsmosis: diffusion of water`);
    await expect(page.getByTestId('paste-preview')).toContainText('3 terms detected');
    expect(await overflowingElements(page), 'paste screen is wider than the phone').toEqual([]);
    await page.getByTestId('paste-continue').tap();
    await expect(page.getByTestId('entry-row')).toHaveCount(3);
    expect(await overflowingElements(page), 'import review is wider than the phone').toEqual([]);
    expect(errors).toEqual([]);
  });

  test('zoom out is off, the top bar has no logo button, and tabs share the width equally', async ({ page }) => {
    await page.goto('#/');
    // Pinch zoom in still works for accessibility; zooming out past the page does not.
    const viewport = await page.locator('meta[name=viewport]').getAttribute('content');
    expect(viewport).toContain('minimum-scale=1');
    expect(viewport).not.toMatch(/user-scalable=no|maximum-scale/);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe('manipulation');

    // Phones have no logo button in the top bar (Home is in the tab bar); search fills that space.
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Recall home' })).toHaveCount(0);
    await expect(banner.getByRole('combobox', { name: 'Search study sets' })).toBeVisible();
    await expect(banner.getByRole('button', { name: /^Theme:/ })).toBeVisible();
    await expect(banner.getByRole('link', { name: 'Settings' })).toBeVisible();

    const setId = await createManualSet(page, 'Spanish', SPANISH);
    await page.goto(`#/study/quiz?set=${setId}`);
    await expect(page.getByTestId('start-quiz')).toBeVisible();

    // The four study modes are equal and every label fits inside its tab.
    const modes = page.getByRole('navigation', { name: 'Study modes' }).getByRole('link');
    await expect(modes).toHaveCount(4);
    expect(new Set(await widths(modes)).size).toBe(1);
    const clipped = await modes.evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
    expect(clipped).toEqual([]);

    // Choice rows split the width evenly.
    for (const group of ['Cards to study', 'Answer with', 'Number of questions']) {
      const options = page.getByRole('radiogroup', { name: group }).getByRole('radio');
      expect(new Set(await widths(options)).size, group).toBe(1);
    }
    expect(await overflowingElements(page)).toEqual([]);
  });
});
