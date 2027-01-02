import type { Page } from '@playwright/test';
import { expect, realFinger, seed, test } from './helpers';

// The due cards on Home: pulled up, the top one becomes the study screen; pulled down above the card, it goes back.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, contextOptions: { reducedMotion: 'no-preference' } });

const DAY = 86_400_000;
const WORDS = ['uno', 'dos', 'tres', 'cuatro', 'cinco'];

async function home(page: Page, count: number, prefs: object = {}) {
  const now = Date.now();
  const cards = WORDS.slice(0, Math.max(1, count)).map((term, i) => ({ id: `c${i}`, term, definition: `meaning of ${term}`, createdAt: now }));
  await seed(page, {
    sets: [{ id: 's1', title: 'Numbers', subject: '', description: '', createdAt: now, updatedAt: now, cards }],
    progress: cards.map((c, i) => ({
      cardId: c.id,
      setId: 's1',
      box: 2,
      reviews: 2,
      correct: 2,
      incorrect: 0,
      streak: 2,
      lastReviewedAt: now - 2 * DAY,
      nextReviewAt: count ? now - DAY - i : now + DAY,
      lastResult: 'correct' as const,
    })),
  });
  await page.evaluate((prefs) => localStorage.setItem('recall:prefs', JSON.stringify(prefs)), prefs);
  await page.goto('#/');
  await expect(page.getByTestId('review-due-card')).toBeVisible();
}

const pile = (page: Page) => page.getByTestId('pile');
const study = (page: Page) => page.getByTestId('pile-layer');
const studying = (page: Page) => expect(page.locator('[data-app]')).toBeHidden();
const atHome = async (page: Page) => {
  await expect(study(page)).toBeHidden();
  await expect(page.locator('[data-app]')).toBeVisible();
};
const word = (page: Page) => pile(page).locator('.card-text');
const answers = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const open = indexedDB.open('recall-study');
        open.onsuccess = () => {
          const all = open.result.transaction('progress').objectStore('progress').getAll();
          all.onsuccess = () => {
            open.result.close();
            resolve((all.result as { reviews: number }[]).reduce((n, p) => n + p.reviews, 0));
          };
        };
      }),
  );

/** Brings the pile into sight and waits until Home has come to rest. */
async function inReach(page: Page) {
  await page.evaluate(() => window.scrollBy(0, document.querySelector('[data-testid=pile]')!.getBoundingClientRect().top - 520));
  await page.waitForTimeout(500);
  const box = (await pile(page).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + 60, top: box.y };
}

test('the top card is pulled out to study it, and put back with the new number', async ({ page }) => {
  await home(page, 5);
  const finger = await realFinger(page);
  const { x, y, top } = await inReach(page);
  const first = (await word(page).textContent())!;

  await finger.down(x, y);
  await finger.move(0, -50);
  await page.waitForTimeout(150);
  await finger.up(); // let go too early
  await atHome(page);

  await finger.down(x, y);
  await finger.move(0, -300);
  await finger.move(0, 290);
  await page.waitForTimeout(150);
  await finger.up(); // taken back
  await atHome(page);

  await finger.down(x, y);
  await finger.move(0, -300);
  await finger.cancel(); // a call comes in
  await atHome(page);

  await finger.down(x, y);
  await finger.move(0, -250);
  await finger.up();
  await studying(page);
  await expect(study(page).getByTestId('flashcard')).toContainText(first);
  await expect(study(page).getByTestId('flashcard-progress')).toHaveText('1 of 5');
  await study(page).getByRole('button', { name: 'Know it' }).click();
  await expect(study(page).getByTestId('flashcard-progress')).toHaveText('2 of 5');
  const next = (await study(page).getByTestId('flashcard').locator('.card-text').first().textContent())!;

  await page.waitForTimeout(500);
  await finger.down(200, 40);
  await finger.move(0, 260);
  await finger.up();
  await atHome(page);
  await expect(page.getByTestId('start-review')).toHaveText(/Review 4 now/);
  await expect(page.getByTestId('streak-count')).toHaveText('1');
  await expect(word(page)).toHaveText(next);
  expect(Math.abs((await pile(page).boundingBox())!.y - top)).toBeLessThan(2);
  await expect(page).toHaveURL(/#\/$/);
});

test('on the card a pull turns it, and nobody loses their place by pulling on', async ({ page }) => {
  await home(page, 5);
  const finger = await realFinger(page);
  await page.getByTestId('start-review').click();
  await studying(page);
  const box = (await study(page).getByTestId('flashcard').boundingBox())!;
  const before = await answers(page);
  await finger.down(200, box.y + 60);
  await finger.move(0, 100);
  await page.waitForTimeout(450);
  await finger.move(0, 300); // on and on
  await finger.up();
  await studying(page);
  await expect(study(page).getByTestId('flashcard')).toHaveAttribute('data-flipped', 'true');
  await expect(page.getByText('Pull down above the card to put it back on Home.')).toBeVisible();

  // Around the card: a short pull, a crooked one, one below the card and one from the edge do nothing.
  await page.waitForTimeout(500);
  for (const [x, y, dx, dy] of [[200, 60, 0, 50], [200, 60, 130, 60], [200, box.y + box.height + 110, 0, 120], [8, 60, 0, 300]]) {
    await finger.down(x, y);
    await finger.move(dx, dy);
    await page.waitForTimeout(150);
    await finger.up();
    await page.waitForTimeout(400);
    await studying(page);
  }
  await expect(study(page).getByTestId('flashcard-progress')).toHaveText('1 of 5');
  await expect(study(page).getByTestId('flashcard')).toHaveAttribute('data-flipped', 'true');

  // Put back while it is turned: the pile shows its front again, and nothing was answered.
  await finger.down(200, 60);
  await finger.move(0, 300);
  await finger.up();
  await atHome(page);
  await expect(page.getByTestId('start-review')).toHaveText(/Review 5 now/);
  expect(await answers(page)).toBe(before);
});

test('caught on the way, the card follows the finger again', async ({ page }) => {
  await home(page, 5);
  const finger = await realFinger(page);
  const { x, y } = await inReach(page);
  await finger.down(x, y);
  await finger.move(0, -200);
  await finger.up();
  await page.waitForTimeout(50);
  await finger.down(x, y - 200);
  await finger.move(0, 260);
  await page.waitForTimeout(150);
  await finger.up();
  await atHome(page);
  expect(await page.evaluate(() => history.state?.usr?.pile)).toBeUndefined();
});

test('scrolling Home over the pile stays scrolling', async ({ page }) => {
  await home(page, 5);
  const finger = await realFinger(page);
  const { x, y } = await inReach(page);
  const scrolled = () => page.evaluate(() => window.scrollY);
  const before = await scrolled();
  await finger.down(x, y);
  await finger.move(0, 150);
  await finger.up();
  await expect.poll(scrolled).toBeLessThan(before - 50);
  await atHome(page);
  await inReach(page);
  await page.evaluate(() => window.scrollBy(0, 4));
  await page.waitForTimeout(50);
  await finger.down(x, y); // Home still moves: this finger goes on scrolling
  await finger.move(0, -200);
  await finger.up();
  await page.waitForTimeout(600);
  await atHome(page);
});

test('the button, the keyboard and the browser\'s back and forward', async ({ page, context }) => {
  await home(page, 5);
  const button = page.getByTestId('start-review');
  await button.focus();
  await page.keyboard.press('Enter');
  await studying(page);
  await page.keyboard.press('Space');
  await expect(study(page).getByTestId('flashcard')).toHaveAttribute('data-flipped', 'true');
  await page.goBack();
  await atHome(page);
  await page.goForward();
  await studying(page);
  await page.reload();
  await studying(page);
  await expect(study(page).getByTestId('flashcard')).toBeVisible();
  await study(page).getByRole('link', { name: 'Exit study mode' }).click();
  await atHome(page);

  await button.click();
  await studying(page);
  await study(page).getByRole('link', { name: 'Written' }).click();
  await expect(page).toHaveURL(/#\/study\/written\?review=1/);
  await page.getByRole('link', { name: 'Exit study mode' }).click();
  await expect(page).toHaveURL(/#\/$/);
  await atHome(page);

  const tab = context.waitForEvent('page');
  await button.click({ modifiers: ['ControlOrMeta'] });
  await expect(await tab).toHaveURL(/#\/study\/flashcards\?review=1/);
});

test('a finished round goes back to Home, and no card is left', async ({ page }) => {
  await home(page, 2);
  await expect(pile(page).locator('.pile-card')).toHaveCount(2);
  await page.getByTestId('start-review').click();
  await studying(page);
  for (const progress of ['1 of 2', '2 of 2']) {
    await expect(study(page).getByTestId('flashcard-progress')).toHaveText(progress);
    await study(page).getByRole('button', { name: 'Know it' }).click();
  }
  await study(page).getByRole('link', { name: 'Done' }).click();
  await atHome(page);
  await expect(page.getByText('All caught up')).toBeVisible();
  await expect(pile(page)).toHaveCount(0);
});

test('the pile shows as many cards as there are, with the side that comes first', async ({ page }) => {
  await home(page, 1, { flashcardFront: 'definition', shuffleFlashcards: true });
  await expect(pile(page).locator('.pile-card')).toHaveCount(1);
  await expect(word(page)).toHaveText('meaning of uno');
  await home(page, 5, { flashcardFront: 'definition' });
  await expect(pile(page).locator('.pile-card')).toHaveCount(3);
});

test('the words about pulling show on the first visit only', async ({ page }) => {
  await home(page, 5);
  const words = page.getByText('Pull the top card up to study it.');
  await expect(words).toBeVisible();
  await inReach(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('recall:hints'))).toContain('pile');
  await page.reload();
  await expect(pile(page)).toBeVisible();
  await expect(words).toBeHidden();
});

test('with Reduce Motion the same pulls work without the movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await home(page, 5);
  const finger = await realFinger(page);
  const { x, y } = await inReach(page);
  await finger.down(x, y);
  await finger.move(0, -250);
  await finger.up();
  await studying(page);
  await finger.down(200, 60);
  await finger.move(0, 300);
  await finger.up();
  await atHome(page);
});
