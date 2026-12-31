import { expect, overflowingElements, seed, test } from './helpers';

for (const width of [320, 1280]) {
  test(`long set titles leave room for the numbers next to them, ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const now = Date.now();
    const set = (id: string, title: string) => ({ id, title, description: '', createdAt: now, updatedAt: now, cards: [{ id: `c${id}`, term: 'mitosis', definition: 'cell division', createdAt: now }] });
    const missed = (setId: string) => ({ cardId: `c${setId}`, setId, box: 1, reviews: 4, correct: 1, incorrect: 3, streak: 0, lastReviewedAt: now - 7_200_000, nextReviewAt: now - 3_600_000, lastResult: 'incorrect' as const });
    await seed(page, {
      sets: [set('a', 'Biology chapter 12: cells, tissues and organs of plants and animals'), set('b', 'Biology'.repeat(12))],
      progress: [missed('a'), missed('b')],
      sessions: [{ id: 'ss1', setIds: ['a'], mode: 'quiz', isReview: false, startedAt: now, endedAt: now, total: 8, correct: 2, incorrect: 6, cardsStudied: 2 }],
    });
    await page.goto('#/');
    await expect(page.getByTestId('due-detail')).toBeVisible();
    expect(await overflowingElements(page)).toEqual([]);

    await page.goto('#/progress');
    const table = page.getByTestId('missed-table');
    const panel = (await table.locator('..').boundingBox())!;
    for (const cell of [table.getByRole('columnheader', { name: 'Level' }), table.getByText('Learning').first()]) {
      const box = (await cell.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(panel.x + panel.width);
    }
  });
}
