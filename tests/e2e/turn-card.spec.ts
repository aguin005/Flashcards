import type { Page } from '@playwright/test';
import { expect, realFinger, seedSet, test } from './helpers';

// Phones, with every animation on.
test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, contextOptions: { reducedMotion: 'no-preference' } });

const WORDS: [string, string][] = [
  ['uno', 'one'],
  ['dos', 'two'],
  ['tres', 'three'],
];

const card = (page: Page) => page.getByTestId('flashcard');
const progress = (page: Page) => page.getByTestId('flashcard-progress');
const flipped = (page: Page, yes: boolean) => expect(card(page)).toHaveAttribute('data-flipped', String(yes));
/** The card lies flat again: nothing but the stylesheet holds it. */
const lies = (page: Page) => expect.poll(() => card(page).evaluate((el) => el.style.transform)).toBe('');

async function open(page: Page, words = WORDS) {
  const setId = await seedSet(page, 'Numbers', words);
  await page.goto(`#/study/flashcards?set=${setId}`);
  await expect(card(page)).toBeVisible();
  const box = (await card(page).boundingBox())!;
  return { finger: await realFinger(page), x: box.x + box.width / 2, y: box.y + 70 };
}

test('a pull turns the card, and the same finger answers', async ({ page }) => {
  const { finger, x, y } = await open(page);
  await finger.down(x, y);
  await finger.move(0, 40);
  await page.waitForTimeout(150);
  await finger.up();
  await lies(page);
  await flipped(page, false); // let go too early

  await finger.down(x, y);
  await finger.move(0, 100);
  await flipped(page, true); // before the finger is up
  await page.waitForTimeout(400);
  await finger.move(60, 0);
  await finger.move(-60, 0);
  await page.waitForTimeout(120);
  await finger.up(); // taken back
  await expect(page.locator('.flip-scene')).toHaveAttribute('style', /translateX\(0px\)/);
  await expect(progress(page)).toHaveText('1 of 3');
  await flipped(page, true);

  await finger.down(x, y);
  await finger.move(0, 100);
  await flipped(page, false); // and back to the word
  await page.waitForTimeout(400);
  await finger.move(-150, 0);
  await finger.up();
  await expect(progress(page)).toHaveText('2 of 3');
  await expect(page.getByText('1 learning')).toBeVisible();
  await flipped(page, false);
});

test('a hasty, crooked or interrupted pull never answers', async ({ page }) => {
  const { finger, x, y } = await open(page);
  await finger.down(x, y);
  await finger.move(130, 190, 90);
  await finger.up();
  await flipped(page, true);
  await lies(page);

  await finger.down(x, y);
  await finger.move(0, 100);
  await page.waitForTimeout(400);
  await finger.move(160, 0);
  await finger.cancel(); // a call comes in
  await flipped(page, false);
  await expect(page.locator('.flip-scene')).toHaveAttribute('style', /translateX\(0px\)/);

  // Pulled on and on, the card only gives a little.
  await finger.down(x, y);
  await finger.move(0, 240);
  await page.waitForTimeout(450);
  await finger.move(0, 120);
  expect(await card(page).evaluate((el) => el.style.transform)).toMatch(/rotateX/);
  await finger.up();
  await lies(page);
  await flipped(page, true);
  await expect(progress(page)).toHaveText('1 of 3');
  await expect(page.getByText('0 known')).toBeVisible();
});

test('a tap and the space bar still turn it, also after a pull', async ({ page }) => {
  const { finger, x, y } = await open(page);
  await finger.down(x, y);
  await finger.move(0, 100);
  await finger.up();
  await flipped(page, true);
  await lies(page);
  await page.touchscreen.tap(x, y);
  await flipped(page, false);
  await page.keyboard.press('Space');
  await flipped(page, true);
  await page.keyboard.press('ArrowUp');
  await flipped(page, false);
});

test('a card longer than the screen scrolls and turns', async ({ page }) => {
  const long = Array(14).fill('The words of a long answer go on for several lines, and then for several more.').join(' ');
  const { finger, x } = await open(page, [['uno', long], ['dos', 'two']]);
  const scrolled = () => page.evaluate(() => window.scrollY);
  await finger.down(x, 560);
  await finger.move(0, -200);
  await finger.up();
  await expect.poll(scrolled).toBeGreaterThan(100);
  await flipped(page, false);
  await finger.down(x, 300);
  await finger.move(0, 80);
  await finger.up(); // the top of the card is out of sight, so this scrolls back to it
  await flipped(page, false);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await finger.down(x, 300);
  await finger.move(0, 100);
  await finger.up();
  await flipped(page, true);
  await lies(page);
  expect(await scrolled()).toBe(0);
});

test('the card shows once that it can be pulled, and the words go after the first pull', async ({ page }) => {
  const { finger, x, y } = await open(page);
  const words = page.getByText('Pull down to turn it');
  const tips = () => card(page).evaluate((el) => el.getAnimations().length);
  await expect(words).toBeVisible();
  await expect.poll(tips).toBe(1);
  await expect.poll(tips).toBe(0);
  await page.reload();
  await expect(words).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await tips()).toBe(0);
  await finger.down(x, y);
  await finger.move(0, 100);
  await page.waitForTimeout(400);
  await finger.move(150, 0);
  await finger.up();
  await expect(progress(page)).toHaveText('2 of 3');
  await expect(words).toBeHidden();
  await expect(page.getByText('Swipe right if you know it')).toBeVisible();
});

test('with Reduce Motion a pull turns the card without the movement', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { finger, x, y } = await open(page);
  await finger.down(x, y);
  await finger.move(0, 60);
  expect(await card(page).evaluate((el) => el.style.transform)).toBe('');
  await flipped(page, false);
  await finger.move(0, 40);
  await flipped(page, true);
  await finger.up();
  await flipped(page, true);
});
