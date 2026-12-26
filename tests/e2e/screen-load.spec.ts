import { expect, test } from './helpers';

test('a screen that cannot be loaded leaves the rest of the app working', async ({ page, context }) => {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await page.goto('./');
  await context.setOffline(true);
  await nav.getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByText('This screen could not open')).toBeVisible();
  await page.getByRole('link', { name: 'Go to dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/flashcards you will remember/);

  await context.setOffline(false);
  await nav.getByRole('link', { name: 'My Study Sets' }).click();
  await expect(page.getByRole('heading', { name: 'My Study Sets' })).toBeVisible();
  await nav.getByRole('link', { name: 'Progress' }).click();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible();
});
