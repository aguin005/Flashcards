import type { Page } from '@playwright/test';
import type { StudySession } from '../../src/types';
import { answerRound, expect, seed, seedSet, SPANISH, test, watchErrors } from './helpers';

// Thursday, December 10, 2026, mid-afternoon: far from midnight, so the day never rolls over mid-test.
const NOW = new Date(2026, 11, 10, 15, 0);

/** Seeds one 4-card set and a 4-answer session on each given day (offsets from NOW). */
async function seedStudiedDays(page: Page, studiedDays: number[]) {
  const t0 = new Date(2026, 10, 1).getTime();
  const cards = SPANISH.map(([term, definition], i) => ({ id: `c_seed${i}`, term, definition, createdAt: t0 }));
  const sessions = studiedDays.map((offset, i): StudySession => {
    const start = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + offset, 12).getTime();
    return { id: `ss_seed${i}`, setIds: ['s_seed'], mode: 'quiz', isReview: false, startedAt: start, endedAt: start + 60_000, total: 4, correct: 4, incorrect: 0, cardsStudied: 4 };
  });
  await seed(page, { sets: [{ id: 's_seed', title: 'Spanish', description: '', createdAt: t0, updatedAt: t0, cards }], sessions });
}

/** Mark every card as known in a flashcards round: 4 answers. */
async function studyRound(page: Page, setId: string) {
  await page.goto(`#/study/flashcards?set=${setId}`);
  await answerRound(page, '2222');
}

const dayRange = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test.describe('Study streaks', () => {
  test.use({ showStreakCelebration: true });

  test.beforeEach(async ({ context }) => {
    await context.clock.install({ time: NOW });
    // A daily goal of 4 cards: one flashcards round of the test set meets it.
    await context.addInitScript(() => {
      try {
        localStorage.setItem('recall:prefs', JSON.stringify({ dailyGoal: 4 }));
      } catch {
        /* storage blocked */
      }
    });
  });

  test('the first session of the day celebrates once and extends the streak', async ({ page }) => {
    const errors = watchErrors(page);
    const setId = await seedSet(page, 'Spanish', SPANISH);

    await page.goto('#/');
    await expect(page.getByTestId('streak-count')).toHaveText('0');
    await expect(page.getByTestId('streak-headline')).toHaveText('Start a streak today');
    await expect(page.getByTestId('streak-chip')).toHaveAccessibleName('No current streak');

    await studyRound(page, setId);
    const celebration = page.getByTestId('streak-celebration');
    await expect(celebration).toBeVisible();
    await expect(page.getByTestId('celebration-count')).toHaveText('1');
    await expect(celebration).toContainText('Your streak starts today');
    await expect(celebration.getByRole('img', { name: 'Thursday, studied' })).toBeVisible();
    await page.getByTestId('celebration-continue').click();
    await expect(celebration).toBeHidden();
    await expect(page.getByTestId('flashcards-summary')).toBeVisible();

    // A second session the same day does not celebrate again.
    await page.getByRole('button', { name: 'Restart all cards' }).click();
    await answerRound(page, '2222');
    await expect(celebration).toBeHidden();

    await page.goto('#/');
    await expect(page.getByTestId('streak-count')).toHaveText('1');
    await expect(page.getByTestId('streak-headline')).toHaveText('You started a streak');
    await expect(page.getByTestId('streak-card')).toContainText('Done today');
    await expect(page.getByTestId('streak-chip')).toHaveAccessibleName('1 day streak, extended today');

    await page.getByTestId('streak-chip').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Streak' })).toBeVisible();
    await expect(page.getByTestId('current-streak')).toContainText('1 day');
    await expect(page.getByTestId('calendar-month')).toHaveText('December 2026');
    await expect(page.getByTestId('streak-calendar').locator('li[data-status="studied"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('a freeze covers a missed day after 7 days in a row', async ({ page }) => {
    const errors = watchErrors(page);
    await seedStudiedDays(page, dayRange(-8, -2));

    await page.goto('#/');
    await expect(page.getByTestId('streak-count')).toHaveText('7');
    await expect(page.getByTestId('streak-headline')).toHaveText('Keep your 7-day streak going');
    await expect(page.getByTestId('freeze-notice')).toContainText('A streak freeze covered Wednesday');
    await expect(page.getByTestId('streak-countdown')).toHaveText(/^Ends in \d+h \d+m$/);
    await expect(page.getByTestId('freeze-count')).toHaveText('No freezes ready. Earn one at 14 days in a row.');
    await expect(page.getByTestId('week-strip').getByRole('img', { name: 'Wednesday, freeze used' })).toBeVisible();

    await page.getByTestId('view-streak').click();
    await expect(page.getByTestId('current-streak')).toContainText('7 days');
    await expect(page.getByTestId('streak-calendar').locator('li[data-status="frozen"]')).toHaveCount(1);
    await expect(page.getByTestId('streak-calendar').locator('li[data-status="studied"]')).toHaveCount(7);
    await expect(page.getByTestId('streak-milestones').locator('li[data-reached="true"]')).toHaveCount(1);
    await expect(page.getByTestId('streak-freezes')).toContainText('0 of 2');
    expect(errors).toEqual([]);
  });

  test('an ended streak can be won back by meeting the daily goal two days running', async ({ page }) => {
    const errors = watchErrors(page);
    await seedStudiedDays(page, dayRange(-6, -2));

    await page.goto('#/');
    await expect(page.getByTestId('streak-count')).toHaveText('0');
    await expect(page.getByTestId('streak-headline')).toHaveText('Your 5-day streak ended');
    const winBack = page.getByTestId('win-back');
    await expect(winBack).toContainText('Win back your 5-day streak');
    await expect(winBack).toContainText('0 of 4 cards');
    await expect(winBack).toContainText('Last chance');

    // Day one: meet the goal.
    await studyRound(page, 's_seed');
    await expect(page.getByTestId('streak-celebration')).toContainText('Meet your daily goal again tomorrow to win back your 5-day streak.');
    await page.getByTestId('celebration-continue').click();
    await page.goto('#/');
    await expect(winBack).toContainText('Goal met');
    await expect(page.getByTestId('streak-count')).toHaveText('1');

    // Day two: meet it again and the old streak comes back, plus both new days.
    await page.clock.setSystemTime(NOW.getTime() + 86_400_000);
    await studyRound(page, 's_seed');
    const celebration = page.getByTestId('streak-celebration');
    await expect(page.getByTestId('celebration-count')).toHaveText('7');
    await expect(celebration).toContainText('You won your streak back');
    await expect(celebration).toContainText('You reached the 7-day milestone');
    await expect(celebration).toContainText('You earned a streak freeze');
    await page.getByTestId('celebration-continue').click();

    await page.goto('#/streak');
    await expect(page.getByTestId('current-streak')).toContainText('7 days');
    await expect(page.getByTestId('streak-calendar').locator('li[data-status="restored"]')).toHaveCount(1);
    await expect(page.getByTestId('streak-freezes')).toContainText('1 of 2');
    await expect(page.getByTestId('win-back')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a round left open overnight counts for both days', async ({ page, context }) => {
    const setId = await seedSet(page, 'Spanish', SPANISH);
    await page.goto(`#/study/flashcards?set=${setId}`);
    await page.getByRole('button', { name: 'Know it' }).click();
    await context.clock.setSystemTime(new Date(2026, 11, 11, 8, 0));
    await page.getByRole('button', { name: 'Know it' }).click();
    await expect(page.getByTestId('flashcard-progress')).toHaveText('3 of 4');

    await page.goto('#/');
    await expect(page.getByTestId('streak-count')).toHaveText('2');
    await expect(page.getByTestId('streak-card')).toContainText('Done today');
    await expect(page.getByText('1 of 4 cards')).toBeVisible();
  });

  test('Home and Progress move on to the new day while they stay open', async ({ page, context }) => {
    const setId = await seedSet(page, 'Spanish', SPANISH);
    await studyRound(page, setId);
    const nextMorning = () => context.clock.setSystemTime(new Date(2026, 11, 11, 16, 0));
    const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

    await page.goto('#/');
    await expect(page.getByText('4 of 4 cards')).toBeVisible();
    await expect(page.getByTestId('review-due-card')).toContainText('All caught up');
    await nextMorning();
    await comeBack();
    await expect(page.getByText('0 of 4 cards')).toBeVisible();
    await expect(page.getByText('Friday, December 11')).toBeVisible();
    await expect(page.getByTestId('review-due-card')).toContainText('4cards due now');

    await context.clock.setSystemTime(NOW);
    await page.goto('#/progress');
    const chart = page.getByTestId('activity-chart');
    await expect(chart.getByRole('img').last()).toHaveAccessibleName(/^Thu, Dec 10: 4 cards/);
    await nextMorning();
    await comeBack();
    await expect(chart.getByRole('img').last()).toHaveAccessibleName(/^Fri, Dec 11: 0 cards/);
  });
});
