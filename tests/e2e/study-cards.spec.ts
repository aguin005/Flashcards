import type { Page } from '@playwright/test';
import { expect, seed, seedSet, test } from './helpers';

const WORDS: [string, string][] = [
  ['uno', 'one'],
  ['dos', 'two'],
  ['tres', 'three'],
  ['cuatro', 'four'],
  ['cinco', 'five'],
];

/** Drives the card with raw pointer events: `[type, dx, pointer id]`, or a number of milliseconds to wait. */
async function pointers(page: Page, steps: ([string, number, number?] | number)[], thenClick?: string) {
  await page.evaluate(
    async ([steps, thenClick]) => {
      const box = document.querySelector('[data-testid=flashcard-swipe]')!;
      box.setPointerCapture = () => {}; // made up pointers cannot be captured
      const { left, top } = box.getBoundingClientRect();
      for (const step of steps) {
        if (typeof step === 'number') {
          await new Promise((r) => setTimeout(r, step));
          continue;
        }
        const [type, dx, pointerId = 1] = step;
        document.querySelector('[data-testid=flashcard]')!.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId, isPrimary: pointerId === 1, pointerType: 'touch', clientX: left + 60 + dx, clientY: top + 90 }),
        );
      }
      if (thenClick) [...document.querySelectorAll('button')].find((b) => b.textContent!.includes(thenClick))!.click();
    },
    [steps, thenClick] as const,
  );
}

test.describe('a swiped card', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } }); // so it has a flight to interrupt

  test('is marked once, even when a button is pressed while it flies out', async ({ page }) => {
    const setId = await seedSet(page, 'Numbers', WORDS);
    await page.goto(`#/study/flashcards?set=${setId}`);
    await expect(page.getByTestId('flashcard')).toBeVisible();
    await pointers(page, [['pointerdown', 0], ['pointermove', 30], ['pointermove', 200], 30, ['pointerup', 200], 30], 'Know it');
    await expect(page.getByTestId('flashcard-progress')).toHaveText('2 of 5');
    await page.waitForTimeout(300); // longer than the flight
    await expect(page.getByTestId('flashcard-progress')).toHaveText('2 of 5');
    await expect(page.getByText('1 known')).toBeVisible();
  });

  test('goes back to its place when a second finger touches it', async ({ page }) => {
    const setId = await seedSet(page, 'Numbers', WORDS);
    await page.goto(`#/study/flashcards?set=${setId}`);
    await expect(page.getByTestId('flashcard')).toBeVisible();
    await pointers(page, [['pointerdown', 0], ['pointermove', 30], ['pointermove', 70], 30, ['pointerdown', 20, 2], ['pointerup', 20, 2], ['pointerup', 70]]);
    await expect(page.locator('.flip-scene')).toHaveAttribute('style', /translateX\(0px\)/);
  });
});

test('a round picks up at the right card after the set was edited', async ({ page }) => {
  const createdAt = Date.now();
  const cards = WORDS.map(([term, definition], i) => ({ id: `c${i}`, term, definition, createdAt }));
  await seed(page, { sets: [{ id: 's1', title: 'Numbers', description: '', createdAt, updatedAt: createdAt, cards }] });
  // Saved at the third card. Since then the first card was deleted and the last two were added.
  await page.evaluate(() =>
    localStorage.setItem(
      'recall:fc:s1',
      JSON.stringify({ order: ['gone', 'c0', 'c1', 'c2'], index: 2, known: ['gone', 'c0'], learning: [], round: 1, finished: false, starredOnly: false, updatedAt: 1 }),
    ),
  );
  await page.goto('#/study/flashcards?set=s1');
  await expect(page.getByTestId('flashcard-front')).toHaveText('dos');
  await expect(page.getByTestId('flashcard-progress')).toHaveText('2 of 5');
});

test('Enter on the star stars the card instead of flipping it', async ({ page }) => {
  const setId = await seedSet(page, 'Numbers', WORDS);
  await page.goto(`#/study/flashcards?set=${setId}`);
  await page.getByRole('button', { name: 'Star uno' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Unstar uno' })).toBeVisible();
  await expect(page.getByTestId('flashcard')).toHaveAttribute('data-flipped', 'false');
});
