import { expect, seed, seedSet, SPANISH, test } from './helpers';

test('the first card opens from Home without asking the server for anything', async ({ page, context }) => {
  const now = Date.now();
  const day = 86_400_000;
  const createdAt = now - 9 * day;
  await seed(page, {
    sets: [
      {
        id: 's1',
        title: 'Made up set',
        description: '',
        createdAt,
        updatedAt: createdAt,
        cards: [{ id: 'c1', term: 'perro', definition: 'dog', createdAt }],
      },
    ],
    progress: [
      {
        cardId: 'c1',
        setId: 's1',
        box: 1,
        reviews: 2,
        correct: 1,
        incorrect: 1,
        streak: 1,
        lastReviewedAt: now - 5 * day,
        nextReviewAt: now - day,
        lastResult: 'correct',
      },
    ],
  });
  await page.goto('./');
  await expect(page.getByTestId('start-review')).toBeVisible();
  await context.setOffline(true);
  await page.getByTestId('start-review').click();
  await expect(page.getByTestId('flashcard')).toBeVisible();
});

test('every other study mode opens from its set without asking the server for anything', async ({ page, context }) => {
  const setId = await seedSet(page, 'Made up set', SPANISH);
  await page.goto(`#/sets/${setId}`);
  await expect(page.getByTestId('mode-quiz')).toBeVisible();
  await context.setOffline(true);
  for (const mode of ['quiz', 'written', 'match']) {
    await page.getByTestId(`mode-${mode}`).click();
    await expect(page.getByTestId(`${mode}-setup`)).toBeVisible();
    await page.getByRole('link', { name: 'Exit study mode' }).click();
  }
});
