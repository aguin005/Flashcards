import { expect, overflowingElements, seedSet, test } from './helpers';

const WORDS: [string, string][] = Array.from({ length: 12 }, (_, i) => [`term ${i}`, `meaning ${i}`]);
const LONG = 'Green plants turn light, water and carbon dioxide into sugar and oxygen. '.repeat(9);

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('the next question and the results start at the top after a long one', async ({ page }) => {
    const setId = await seedSet(page, 'Long', [0, 1, 2, 3].map((i) => [`plant ${i}`, `${i} ${LONG}`]));
    await page.goto(`#/study/quiz?set=${setId}`);
    await page.getByRole('radio', { name: 'Definition', exact: true }).click();
    await page.getByTestId('start-quiz').click();
    for (let q = 1; q <= 4; q++) {
      await expect(page.getByTestId('question-progress')).toHaveText(`Question ${q} of 4`);
      await expect(page.getByTestId('quiz-prompt')).toBeInViewport();
      await page.getByTestId('quiz-option').last().click();
      await page.getByTestId('quiz-next').click();
    }
    await expect(page.getByTestId('score-percent')).toBeInViewport();

    // The same for the buttons under a long flashcard.
    await page.goto(`#/study/flashcards?set=${setId}`);
    await page.getByRole('button', { name: 'Know it' }).click();
    await expect(page.getByTestId('flashcard-progress')).toHaveText('2 of 4');
    await expect(page.getByTestId('flashcard-progress')).toBeInViewport();
  });

  test('missed questions keep long words and line breaks inside the card', async ({ page }) => {
    const word = 'https://example.com/' + 'verylongword'.repeat(10);
    const setId = await seedSet(page, 'Steps', [['recipe', 'Heat it\nAdd salt\nStir'], [word, `see ${word}`]]);
    await page.goto(`#/study/quiz?set=${setId}`);
    await page.getByRole('radio', { name: 'Definition', exact: true }).click();
    await page.getByTestId('start-quiz').click();
    for (let q = 0; q < 2; q++) {
      const prompt = await page.getByTestId('quiz-prompt').innerText();
      await expect(page.getByTestId('quiz-option').filter({ hasText: 'Heat it' }).locator('span').last()).toHaveText('Heat it\nAdd salt\nStir', { useInnerText: true });
      await page.getByTestId('quiz-option').filter({ hasText: prompt === 'recipe' ? 'see' : 'Heat it' }).click();
      await page.getByTestId('quiz-next').click();
    }
    await expect(page.getByTestId('missed-item')).toHaveCount(2);
    expect(await overflowingElements(page)).toEqual([]);
  });
});

test('the number of questions can be emptied and typed again', async ({ page }) => {
  const setId = await seedSet(page, 'Words', WORDS);
  await page.goto(`#/study/quiz?set=${setId}`);
  const box = page.getByLabel('Custom number of questions');
  await expect(box).toHaveValue('10');
  await box.press('End');
  for (const key of ['Backspace', 'Backspace', '7']) await box.press(key);
  await expect(box).toHaveValue('7');
  await page.getByTestId('start-quiz').click();
  await expect(page.getByTestId('question-progress')).toHaveText('Question 1 of 7');
});

test('Enter that picks a Japanese word does not hand in the answer', async ({ page }) => {
  const setId = await seedSet(page, 'Words', WORDS);
  await page.goto(`#/study/written?set=${setId}`);
  await page.getByTestId('start-written').click();
  const input = page.getByTestId('written-input');
  await input.fill('かぎ');
  const enter = { key: 'Enter', bubbles: true, cancelable: true };
  await input.dispatchEvent('keydown', { ...enter, isComposing: true });
  await input.dispatchEvent('keydown', { ...enter, keyCode: 229 }); // Safari
  await expect(page.getByTestId('written-submit')).toBeVisible();
  await input.press('Enter');
  await expect(page.getByTestId('written-feedback')).toBeVisible();
});

test('one miss in 200 is not a perfect score', async ({ page }) => {
  const setId = await seedSet(page, 'Many', Array.from({ length: 200 }, (_, i) => [`term ${i}`, `meaning ${i}`]));
  await page.goto(`#/study/quiz?set=${setId}`);
  await page.getByRole('radio', { name: 'Definition', exact: true }).click();
  await page.getByRole('radio', { name: 'All', exact: true }).click();
  await page.getByTestId('start-quiz').click();
  await page.evaluate(async () => {
    const text = (el: Element) => el.lastElementChild!.textContent!.trim();
    for (let q = 0; q < 200; q++) {
      const right = document.querySelector('[data-testid=quiz-prompt]')!.textContent!.replace('term', 'meaning');
      const options = [...document.querySelectorAll<HTMLElement>('[data-testid=quiz-option]')];
      options.find((o) => (text(o) === right) === q > 0)!.click();
      await new Promise((r) => setTimeout(r));
      document.querySelector<HTMLElement>('[data-testid=quiz-next]')!.click();
      await new Promise((r) => setTimeout(r));
    }
  });
  await expect(page.getByTestId('score')).toContainText('199 of 200 correct · Great work!');
  await expect(page.getByTestId('score-percent')).toHaveText('99%');
});

test('Match says how many rounds there really are', async ({ page }) => {
  const setId = await seedSet(page, 'Words', WORDS.slice(0, 7));
  await page.goto(`#/study/match?set=${setId}`);
  await expect(page.getByText('7 cards in 1 round', { exact: true })).toBeVisible();
  await page.getByTestId('start-match').click();
  await expect(page.getByTestId('match-term')).toHaveCount(7);
});
