import { writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, test, watchErrors } from './helpers';

// Runs in the phone project, where most of the glass lives (tab bar, toolbar capsules, sheets).

const WORDS = ['perro', 'gato', 'pájaro', 'caballo', 'vaca', 'oveja', 'cerdo', 'pato'];

/** Seeds enough sets with long descriptions that pages scroll and text passes under the glass. */
async function seedLongLibrary(page: Page, path: string) {
  const t0 = new Date(2026, 10, 1).getTime();
  const sets = Array.from({ length: 8 }, (_, s) => ({
    id: `s_glass${s}`,
    title: `Glass set ${s + 1}`,
    description: 'A long description of what this set covers, so there is plenty of text to scroll under the glass bars.',
    createdAt: t0 + s,
    updatedAt: t0 + s,
    cards: WORDS.map((term, i) => ({ id: `c_glass${s}_${i}`, term, definition: `meaning ${i}`, createdAt: t0 })),
  }));
  writeFileSync(path, JSON.stringify({ format: 'recall-study-backup', version: 1, exportedAt: new Date().toISOString(), sets, progress: [], sessions: [] }));
  await page.goto('#/settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('import-backup').click();
  await (await chooser).setFiles(path);
  await page.getByTestId('import-merge').click();
  await expect(page.getByText('Imported 8 study sets')).toBeVisible();
}

/**
 * Measures text contrast from real pixels: hides the text with injected CSS,
 * screenshots the area it covered, and returns the worst ratio between the
 * text color and any pixel of the glass behind it.
 */
async function worstContrast(page: Page, clip: { x: number; y: number; width: number; height: number }, color: string, hideCss: string) {
  const style = await page.addStyleTag({ content: hideCss });
  const png = await page.screenshot({ clip, animations: 'disabled' });
  await style.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ data, color }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [tr, tg, tb] = ctx.getImageData(0, 0, 1, 1).data;
      const ch = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const lum = (r: number, g: number, b: number) => 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
      const text = lum(tr, tg, tb);
      let worst = Infinity;
      for (let i = 0; i < pixels.length; i += 4) {
        const bg = lum(pixels[i], pixels[i + 1], pixels[i + 2]);
        worst = Math.min(worst, (Math.max(bg, text) + 0.05) / (Math.min(bg, text) + 0.05));
      }
      return worst;
    },
    { data: png.toString('base64'), color },
  );
}

async function tabLabelContrast(page: Page, name: string) {
  const label = page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name }).locator('.tab-label');
  const box = (await label.boundingBox())!;
  const color = await label.evaluate((el) => getComputedStyle(el).color);
  return worstContrast(page, box, color, '.tab-label { color: transparent !important; }');
}

const tabBar = (page: Page) => page.locator('.tabbar');

test.describe('Liquid glass', () => {
  test('tab bar labels stay readable over busy text in light and dark mode', async ({ page }, testInfo) => {
    const errors = watchErrors(page);
    await seedLongLibrary(page, testInfo.outputPath('library.json'));
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto('#/sets');
      await expect(page.getByText('Glass set 8')).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 260));
      await expect(tabBar(page)).toHaveAttribute('data-collapsed');
      await expect(tabBar(page)).toHaveAttribute('data-tone', scheme);
      await page.evaluate(() => window.scrollTo(0, 240)); // a small step back up expands the bar
      await expect(tabBar(page)).not.toHaveAttribute('data-collapsed');
      await page.waitForTimeout(800); // let the labels finish growing back
      for (const name of ['Sets', 'Home', 'Review']) {
        expect(await tabLabelContrast(page, name), `${name} label in ${scheme} mode`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(errors).toEqual([]);
  });

  test('toolbar glass turns clear and dims over the welcome banner, and stays readable', async ({ page }) => {
    await page.goto('#/');
    const banner = page.getByText('Welcome to Recall');
    await expect(banner).toBeVisible();
    const search = page.locator('.glass:has(input[type=search])');
    await expect(search).toHaveAttribute('data-tone', 'light');

    // Scroll the purple banner under the floating toolbar.
    await page.evaluate(() => window.scrollTo(0, 90));
    await expect(search).toHaveAttribute('data-tone', 'media');
    const input = page.getByLabel('Search study sets');
    const box = (await input.boundingBox())!;
    const color = await input.evaluate((el) => getComputedStyle(el, '::placeholder').color);
    const ratio = await worstContrast(
      page,
      { x: box.x + 40, y: box.y + 12, width: Math.min(60, box.width - 48), height: box.height - 24 },
      color,
      'input[type=search]::placeholder { color: transparent !important; }',
    );
    expect(ratio, 'search placeholder over the banner').toBeGreaterThanOrEqual(4.5);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(search).toHaveAttribute('data-tone', 'light');
  });

  test('the tab bar collapses while scrolling down and expands on the way back up', async ({ page }, testInfo) => {
    await seedLongLibrary(page, testInfo.outputPath('library.json'));
    await page.goto('#/sets');
    await expect(page.getByText('Glass set 8')).toBeVisible();
    const bar = tabBar(page);
    const wide = (await bar.boundingBox())!.width;

    await page.mouse.wheel(0, 300);
    await expect(bar).toHaveAttribute('data-collapsed');
    await expect.poll(async () => (await bar.boundingBox())!.width).toBeLessThan(wide - 40);
    // Labels fade out but every tab keeps its name and still works.
    const nav = page.getByRole('navigation', { name: 'Main' }).last();
    await expect(nav.getByRole('link', { name: 'Progress' })).toBeVisible();
    // Measure once the spring settles: it overshoots slightly on the way down.
    await bar.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))),
    );
    const tab = (await nav.getByRole('link', { name: 'Home' }).boundingBox())!;
    expect(tab.height).toBeGreaterThanOrEqual(44);

    await page.mouse.wheel(0, -200);
    await expect(bar).not.toHaveAttribute('data-collapsed');
    await nav.getByRole('link', { name: 'Progress' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  });

  test('glass bends the backdrop in Chromium and the droplet follows the active tab', async ({ page }) => {
    await page.goto('#/');
    const bar = tabBar(page);
    await expect.poll(() => bar.evaluate((el) => el.style.getPropertyValue('--glass-lens'))).toMatch(/^url\(#glass-lens-\d+\)$/);
    const id = (await bar.evaluate((el) => el.style.getPropertyValue('--glass-lens'))).slice(5, -1);
    await expect(page.locator(`filter#${id} feDisplacementMap`)).toHaveCount(1);
    const filter = await bar.evaluate((el) => getComputedStyle(el, '::before').backdropFilter);
    expect(filter).toContain('url(');

    const droplet = bar.locator('.glass-droplet');
    const home = (await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'Home' }).boundingBox())!;
    await expect.poll(async () => Math.abs((await droplet.boundingBox())!.x - home.x)).toBeLessThan(4);
    await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'Review' }).click();
    const review = (await page.getByRole('navigation', { name: 'Main' }).last().getByRole('link', { name: 'Review' }).boundingBox())!;
    await expect.poll(async () => Math.abs((await droplet.boundingBox())!.x - review.x)).toBeLessThan(4);
  });

  test('Reduce transparency swaps the glass for solid surfaces and is remembered', async ({ page }) => {
    await page.goto('#/settings');
    const backdrop = () => tabBar(page).evaluate((el) => getComputedStyle(el, '::before').backdropFilter);
    expect(await backdrop()).toContain('blur');
    await page.getByRole('switch', { name: 'Reduce transparency' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-glass', 'solid');
    expect(await backdrop()).toBe('none');
    const surface = await tabBar(page).evaluate((el) => getComputedStyle(el, '::before').backgroundColor);
    expect(surface).toBe('rgb(255, 255, 255)');

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-glass', 'solid');
    await expect(page.getByRole('switch', { name: 'Reduce transparency' })).toHaveAttribute('aria-checked', 'true');
  });

  test('increased contrast makes the glass opaque with a stronger edge', async ({ page }) => {
    await page.emulateMedia({ contrast: 'more' });
    await page.goto('#/');
    const styles = await tabBar(page).evaluate((el) => ({
      backdrop: getComputedStyle(el, '::before').backdropFilter,
      surface: getComputedStyle(el, '::before').backgroundColor,
      edge: getComputedStyle(el, '::after').backgroundColor,
    }));
    expect(styles).toEqual({ backdrop: 'none', surface: 'rgb(255, 255, 255)', edge: 'rgb(100, 116, 139)' });
  });

  test('menus open toward the room they have and never sit under the tab bar', async ({ page }, testInfo) => {
    await seedLongLibrary(page, testInfo.outputPath('library.json'));
    await page.goto('#/sets/s_glass0');
    await page.getByRole('button', { name: 'More actions' }).click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await page.waitForTimeout(700); // let the morph finish
    const box = (await menu.boundingBox())!;
    const viewport = page.viewportSize()!;
    const bar = (await tabBar(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(page.getByText('Set duplicated')).toBeVisible();
  });
});
