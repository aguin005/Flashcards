import type { Page } from '@playwright/test';
import { expect, seed, seedSet, test } from './helpers';

// Phones, with every animation on.
test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, contextOptions: { reducedMotion: 'no-preference' } });

const WORDS: [string, string][] = [
  ['uno', 'one'],
  ['dos', 'two'],
  ['tres', 'three'],
  ['cuatro', 'four'],
  ['cinco', 'five'],
];

const progress = (page: Page) => page.getByTestId('flashcard-progress');

async function openCards(page: Page) {
  const setId = await seedSet(page, 'Numbers', WORDS);
  await page.goto(`#/study/flashcards?set=${setId}`);
  await expect(page.getByTestId('flashcard')).toBeVisible();
}

/** A finger that goes `dx` in `ms`; returns what the screen shows in the frame after it lets go. */
async function swipe(page: Page, dx: number, ms: number) {
  return page.evaluate(
    async ([dx, ms]) => {
      const box = document.querySelector('[data-testid=flashcard-swipe]')!;
      box.setPointerCapture = () => {}; // made up pointers cannot be captured
      const { left, top } = box.getBoundingClientRect();
      const send = (type: string, x: number) =>
        document
          .querySelector('[data-testid=flashcard]')!
          .dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, pointerType: 'touch', clientX: left + 120 + x, clientY: top + 90 }));
      send('pointerdown', 0);
      const start = performance.now();
      for (let t = 0; t < 1; ) {
        await new Promise(requestAnimationFrame);
        t = Math.min(1, (performance.now() - start) / ms);
        send('pointermove', dx * t);
      }
      send('pointerup', dx);
      await new Promise(requestAnimationFrame);
      return {
        front: document.querySelector('[data-testid=flashcard-front]')!.textContent,
        leaving: [...document.querySelectorAll('[data-leaving]')].map((el) => el.querySelector('p')!.textContent),
      };
    },
    [dx, ms] as const,
  );
}

test.describe('a flashcard', () => {
  test('that is flicked counts, and the next one is there in the same moment', async ({ page }) => {
    await openCards(page);
    expect(await swipe(page, 80, 70)).toEqual({ front: 'dos', leaving: ['uno'] });
    await expect(page.locator('[data-leaving]')).toHaveCount(0);
    await expect(progress(page)).toHaveText('2 of 5');
    await expect(page.getByText('1 known')).toBeVisible();
  });

  test('that is moved the same way slowly springs back', async ({ page }) => {
    await openCards(page);
    expect(await swipe(page, 80, 700)).toEqual({ front: 'uno', leaving: [] });
    await expect(page.locator('.flip-scene')).toHaveAttribute('style', /translateX\(0px\)/);
    await expect(progress(page)).toHaveText('1 of 5');
  });

  test('leaves for each quick answer, and nobody has to wait for it', async ({ page }) => {
    await openCards(page);
    await page.getByRole('button', { name: 'Know it' }).click();
    for (const key of ['1', '2', '1']) await page.keyboard.press(key);
    await expect(progress(page)).toHaveText('5 of 5');
    await expect(page.getByText('2 learning')).toBeVisible();
    await expect(page.getByText('2 known')).toBeVisible();
    await expect(page.locator('[data-leaving]')).toHaveCount(0);
  });

  test('can be tapped right after a quick swipe with a real finger', async ({ page }) => {
    await openCards(page);
    const finger = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const box = (await page.getByTestId('flashcard').boundingBox())!;
    const y = box.y + 100;
    for (const [direction, card] of [[1, 2], [-1, 3], [1, 4]]) {
      const x = box.x + box.width / 2 - direction * 75;
      await touch('touchStart', x, y);
      for (let i = 1; i <= 4; i++) {
        await touch('touchMove', x + direction * i * 38, y + i);
        await page.waitForTimeout(10);
      }
      await touch('touchEnd');
      await expect(progress(page)).toHaveText(`${card} of 5`);
      await page.waitForTimeout(300);
      await touch('touchStart', box.x + 120, y + 60);
      await touch('touchEnd');
      await expect(page.getByTestId('flashcard')).toHaveAttribute('data-flipped', 'true', { timeout: 1500 });
      await page.waitForTimeout(400);
    }
  });

  test('stays put with Reduce Motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openCards(page);
    expect(await swipe(page, 200, 60)).toEqual({ front: 'dos', leaving: [] });
  });
});

test('a sheet keeps its text until it is gone, and the page below works at once', async ({ page }) => {
  const setId = await seedSet(page, 'Numbers', WORDS);
  await page.goto(`#/sets/${setId}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete set' }).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeVisible();
  const closing = await cancel.evaluate(async (button: HTMLElement) => {
    const dialog = button.closest('dialog')!;
    button.click();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return { open: dialog.open, title: dialog.querySelector('h2')?.textContent, shown: getComputedStyle(dialog).display };
  });
  expect(closing).toEqual({ open: false, title: 'Delete “Numbers”?', shown: 'block' });
  await expect(page.locator('dialog h2')).toHaveCount(0);
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the button for the next question is on the screen after an answer, motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    const long = 'and this meaning is long enough to need several lines on a phone';
    const setId = await seedSet(page, 'Numbers', WORDS.map(([a, b]) => [a, `${b}, ${long}`]));
    await page.goto(`#/study/quiz?set=${setId}`);
    await page.getByRole('radio', { name: 'Definition', exact: true }).click();
    await page.getByTestId('start-quiz').click();
    for (const question of [2, 3]) {
      await page.getByTestId('quiz-option').first().click();
      await expect(page.getByTestId('quiz-next')).toBeInViewport({ ratio: 1 });
      await page.getByTestId('quiz-next').click();
      await expect(page.getByTestId('question-progress')).toHaveText(`Question ${question} of 5`);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    }
  });
}

test('going back to the list of sets returns to where you were', async ({ page }) => {
  const now = Date.now();
  const sets = Array.from({ length: 14 }, (_, i) => ({
    id: `s${i}`,
    title: `Set ${i}`,
    description: '',
    createdAt: now - i,
    updatedAt: now - i,
    cards: [{ id: `c${i}`, term: 'uno', definition: 'one', createdAt: now }],
  }));
  await seed(page, { sets });
  await page.goto('#/sets');
  const card = page.getByRole('link', { name: 'Set 9' });
  await card.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(300);
  for (const back of [() => page.getByRole('link', { name: 'My Study Sets' }).click(), () => page.goBack()]) {
    await card.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Set 9' })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await back();
    await expect(card).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
  }
});

test('the clock of Match stands still while the page is out of sight', async ({ page }) => {
  await page.clock.install();
  const setId = await seedSet(page, 'Numbers', WORDS.slice(0, 2));
  await page.goto(`#/study/match?set=${setId}`);
  await page.getByTestId('start-match').click();
  const see = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await page.getByTestId('match-term').first().click();
  await page.clock.runFor(2000);
  await see(true);
  await page.clock.fastForward(60_000);
  await see(false);
  await page.clock.runFor(1000);
  await expect(page.getByLabel('Elapsed time')).toHaveText(/^\s*0:0[34]/);
});

test.describe('on a small phone', () => {
  test.use({ viewport: { width: 320, height: 568 }, showStreakCelebration: true });

  test('the streak celebration opens at its flame, in full size', async ({ page }) => {
    const setId = await seedSet(page, 'Numbers', WORDS.slice(0, 1));
    await page.goto(`#/study/flashcards?set=${setId}`);
    await page.getByRole('button', { name: 'Know it' }).click();
    const flame = page.getByTestId('streak-celebration').locator('svg').first();
    await expect(flame).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => Math.round((await flame.boundingBox())!.height)).toBe(80);
  });

  test('a long subject leaves room for the title of the set', async ({ page }) => {
    const now = Date.now();
    const cards = [{ id: 'c1', term: 'uno', definition: 'one', createdAt: now }];
    await seed(page, {
      sets: [{ id: 's1', title: 'Rivers of the world', subject: 'Geography and environmental systems', description: '', createdAt: now, updatedAt: now, cards }],
    });
    await page.goto('#/sets');
    const card = (await page.getByTestId('set-card').boundingBox())!;
    const title = (await page.getByRole('heading', { name: 'Rivers of the world' }).boundingBox())!;
    const subject = (await page.getByTitle('Geography and environmental systems').boundingBox())!;
    expect(title.width).toBeGreaterThan(100);
    expect(subject.x + subject.width).toBeLessThan(card.x + card.width);
  });
});
