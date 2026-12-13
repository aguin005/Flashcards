import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test, watchErrors } from './helpers';

const DAY = 86_400_000;
const WORDS = ['perro', 'gato', 'pájaro', 'caballo', 'vaca', 'oveja'];

/**
 * One set of six cards: two were due before today (overdue), two came due earlier today,
 * and two are not due yet. A few sessions this week give the progress chart some bars.
 */
async function seedStudyData(page: Page) {
  const now = Date.now();
  const startToday = new Date(now).setHours(0, 0, 0, 0);
  const nextReview = [startToday - 2 * DAY, startToday - DAY, startToday + 1, startToday + 1, now + DAY, now + 2 * DAY];
  const cards = WORDS.map((term, i) => ({ id: `c_pol${i}`, term, definition: `meaning ${i}`, createdAt: now - 10 * DAY }));
  const set = { id: 's_pol', title: 'Polish set', description: 'Animals in Spanish.', createdAt: now - 10 * DAY, updatedAt: now - DAY, cards };
  const progress = cards.map((c, i) => ({
    cardId: c.id,
    setId: 's_pol',
    box: 2,
    reviews: 3,
    correct: 2,
    incorrect: 1,
    streak: 1,
    lastReviewedAt: now - 3 * DAY,
    nextReviewAt: nextReview[i],
    lastResult: 'correct',
  }));
  const sessions = [1, 2, 4].map((d) => ({
    id: `ses_pol${d}`,
    setIds: ['s_pol'],
    mode: 'quiz',
    isReview: false,
    startedAt: now - d * DAY,
    endedAt: now - d * DAY + 60_000,
    total: 6,
    correct: 4,
    incorrect: 2,
    cardsStudied: 6,
  }));
  const path = test.info().outputPath('polish-backup.json');
  writeFileSync(path, JSON.stringify({ format: 'recall-study-backup', version: 1, exportedAt: new Date().toISOString(), sets: [set], progress, sessions }));
  await page.goto('#/settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-backup').click();
  await (await chooser).setFiles(path);
  await page.getByTestId('import-merge').click();
  await expect(page.getByText('Imported 1 study set')).toBeVisible();
}

/**
 * Finds small text (under 14px) whose contrast with its background is below 4.5:1.
 * Colors are read through a canvas, so any CSS color syntax works. Text on glass, on
 * gradients, or inside faded (disabled) controls is skipped: the glass tests measure
 * glass from real pixels, and disabled controls are exempt.
 */
async function lowContrastSmallText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = (c: number[]) => {
      const [r, g, b] = c.map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const problems: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (el instanceof SVGElement || el.closest('svg, .glass, .sr-only, [aria-hidden="true"]')) continue;
      const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim());
      if (!ownText) continue;
      const style = getComputedStyle(el);
      if (parseFloat(style.fontSize) >= 14 || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      // Walk up for the background, stopping at the first opaque layer.
      const layers: number[][] = [];
      let unknown = false;
      for (let node: HTMLElement | null = el; node; node = node.parentElement) {
        const s = getComputedStyle(node);
        if (parseFloat(s.opacity) < 1 || s.backgroundImage !== 'none') {
          unknown = true;
          break;
        }
        const bg = rgba(s.backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 1) break;
      }
      if (unknown) continue;
      let bg = [255, 255, 255];
      for (const layer of layers.reverse()) bg = over(layer, bg);
      const fg = over(rgba(style.color), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < 4.5) problems.push(`"${el.textContent!.trim().slice(0, 40)}" ${ratio.toFixed(2)}:1 at ${style.fontSize}`);
    }
    return problems;
  });
}

test.describe('Design polish', () => {
  test('the review card says how many cards are due now and how many are overdue', async ({ page }) => {
    await seedStudyData(page);
    await page.goto('#/');
    const card = page.getByTestId('review-due-card');
    await expect(card).toContainText('cards due now');
    await expect(page.getByTestId('due-detail')).toHaveText('2 are overdue. Review them today so they stay fresh.');
    await expect(page.getByTestId('start-review')).toHaveText(/Review 4 now/);
    // Colored buttons cast a shadow in their own hue, not gray: compare the shadow's color
    // with the button's background through a canvas, which reads any CSS color syntax.
    const [shadow, fill] = await page.getByTestId('start-review').evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgb = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const style = getComputedStyle(el);
      const colors = style.boxShadow.match(/(?:rgba?|oklab|oklch|lab|lch|color)\([^)]*\)/g) ?? [];
      const visible = colors.filter((c) => !/^rgba\(0, 0, 0, 0\)$/.test(c));
      return [rgb(visible.at(-1) ?? 'transparent'), rgb(style.backgroundColor)];
    });
    for (let i = 0; i < 3; i++) expect(Math.abs(shadow[i] - fill[i]), `shadow ${shadow} vs fill ${fill}`).toBeLessThanOrEqual(12);
  });

  test('link previews: Open Graph tags point at a 1200×630 image that ships with the app', async ({ page }) => {
    await page.goto('#/');
    const meta = (selector: string) => page.locator(`head meta[${selector}]`).getAttribute('content');
    expect(await meta('property="og:title"')).toBe('Recall · Study');
    expect(await meta('property="og:description"')).toContain('Flashcards, quizzes and streaks');
    expect(await meta('property="og:image"')).toBe('https://aguin005.github.io/Flashcards/og.png');
    expect(await meta('name="twitter:card"')).toBe('summary_large_image');

    const image = await page.request.get('og.png');
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toContain('image/png');
    const png = await image.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });

  test('keyboard focus shows a ring on the Written answer box and the progress chart', async ({ page }) => {
    await seedStudyData(page);
    await page.goto('#/study/written?set=s_pol');
    await page.getByTestId('start-written').click();
    const input = page.getByTestId('written-input');
    await input.focus();
    const ring = await input.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(ring, 'the focused answer box draws a ring').not.toBe('none');

    await page.goto('#/progress');
    const days = page.locator('svg g[role="img"]');
    await expect(days.first()).toBeVisible();
    await days.nth(0).focus();
    await page.keyboard.press('Tab');
    await expect(days.nth(1)).toBeFocused();
    const opacity = (i: number) => days.nth(i).getByTestId('chart-focus-ring').evaluate((el) => getComputedStyle(el).opacity);
    expect(await opacity(1)).toBe('1');
    expect(await opacity(0)).toBe('0');
  });

  test('small text keeps at least 4.5:1 contrast and fades follow an eased curve', async ({ page }) => {
    const errors = watchErrors(page);
    await seedStudyData(page);
    const screens: [string, ReturnType<Page['getByTestId']>][] = [
      ['#/', page.getByTestId('review-due-card')],
      ['#/sets', page.getByText('Polish set').first()],
      ['#/sets/s_pol', page.getByTestId('card-row').first()],
      ['#/review', page.getByTestId('due-card').first()],
      ['#/progress', page.getByTestId('missed-table')],
      ['#/streak', page.getByTestId('streak-freezes')],
      ['#/settings', page.getByTestId('import-backup')],
      ['#/study/quiz?set=s_pol', page.getByTestId('start-quiz')],
    ];
    for (const [route, ready] of screens) {
      await page.goto(route);
      await expect(ready).toBeVisible();
      expect(await lowContrastSmallText(page), `small text on ${route}`).toEqual([]);
    }

    // The scroll fades are sampled from an ease curve: many stops, not a straight two-stop ramp.
    const stops = await page.locator('.scroll-edge-top').first().evaluate((el) => getComputedStyle(el).backgroundImage.match(/\d%/g)?.length ?? 0);
    expect(stops).toBeGreaterThanOrEqual(8);
    expect(errors).toEqual([]);
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 320, height: 740 } });

    test('the streak card starts every block on one edge, and filters stay on one line', async ({ page }) => {
      await seedStudyData(page);
      await page.goto('#/');
      const card = page.getByTestId('streak-card');
      await expect(card).toBeVisible();
      const left = (el: ReturnType<Page['locator']>) => el.evaluate((n) => Math.round(n.getBoundingClientRect().left));
      const flame = card.locator('svg:visible').first();
      const edges = [await left(flame), await left(page.getByTestId('streak-headline')), await left(page.getByTestId('week-strip'))];
      expect(Math.max(...edges) - Math.min(...edges), `left edges ${edges.join(', ')}`).toBeLessThanOrEqual(2);

      await page.goto('#/upload?mode=paste');
      await page.getByTestId('paste-input').fill(['perro - dog', 'gato - cat', ...Array.from({ length: 12 }, () => 'perro - dog'), 'vaca'].join('\n'));
      await page.getByTestId('paste-continue').click();
      await expect(page.getByTestId('entry-row').first()).toBeVisible();
      const filters = page.getByRole('radiogroup', { name: 'Filter entries' }).getByRole('radio');
      await expect(filters).toHaveCount(5);
      await expect(filters.nth(2)).toHaveText(/^Flagged/);
      const heights = await filters.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
      expect(new Set(heights).size, `option heights ${heights.join(', ')}`).toBe(1);
    });
  });
});
