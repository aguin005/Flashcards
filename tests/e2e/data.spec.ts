import { readFileSync, writeFileSync } from 'node:fs';
import type { StudySession } from '../../src/types';
import { answerRound, expect, importPdf, seed, seedSet, SPANISH, test, watchErrors } from './helpers';

/** A set whose cards were all answered once, in the form the app stores and exports. */
function studiedSet(title: string, count: number) {
  const cards = Array.from({ length: count }, (_, i) => ({ id: `${title} ${i}`, term: `Term ${i}`, definition: `Meaning ${i}`, createdAt: 1 }));
  const progress = cards.map((c) => ({ cardId: c.id, setId: title, box: 1, reviews: 1, correct: 1, incorrect: 0, streak: 1 }));
  const session: StudySession = { id: title, setIds: [title], mode: 'quiz', isReview: false, startedAt: 1, endedAt: 2, total: count, correct: count, incorrect: 0, cardsStudied: count };
  return { sets: [{ id: title, title, description: '', cards, createdAt: 1, updatedAt: 1 }], progress, sessions: [session] };
}

test.describe('Study set management and data', () => {
  test('create, edit, search, duplicate, and delete sets', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('#/sets/new');
    await page.locator('#title').fill('Spanish');
    await page.getByRole('button', { name: 'Add card' }).click(); // a new set starts with three rows
    const terms = page.locator('textarea[id^="term-"]');
    // "Add card" moves focus to the new row on the next frame; wait, or the fills land in it.
    await expect(terms.nth(3)).toBeFocused();
    for (const [i, [term, definition]] of SPANISH.entries()) {
      await terms.nth(i).fill(term);
      await page.locator('textarea[id^="def-"]').nth(i).fill(definition);
    }
    await page.getByTestId('save-editor').click();
    await expect(page).toHaveURL(/#\/sets\/s_/);
    await expect(page.getByTestId('card-row')).toHaveCount(4);
    const setUrl = page.url();

    // Edit: rename, add a card with paste import, delete a card.
    await page.getByRole('link', { name: 'Edit' }).click();
    await page.locator('#title').fill('Spanish animals');
    await page.getByRole('button', { name: 'Paste terms' }).click();
    await page.getByLabel('Text to import').fill('vaca\tcow\noveja: sheep');
    await page.getByRole('button', { name: 'Add 2 cards' }).click();
    await page.getByRole('button', { name: 'Delete card 1' }).click();
    await page.getByTestId('save-editor').click();
    await expect(page.getByRole('heading', { name: 'Spanish animals' })).toBeVisible();
    await expect(page.getByTestId('card-row')).toHaveCount(5);
    await expect(page.getByText('perro')).toHaveCount(0);

    // The notification covers the first card for four seconds.
    await page.getByRole('button', { name: 'Dismiss notification' }).last().click();

    // Search within the set, star a card, filter starred.
    await page.getByLabel('Search cards in this set').fill('sheep');
    await expect(page.getByTestId('card-row')).toHaveCount(1);
    await page.getByRole('button', { name: 'Star oveja' }).click();
    await page.getByLabel('Search cards in this set').fill('');
    await page.getByRole('radio', { name: 'Starred 1' }).click();
    await expect(page.getByTestId('card-row')).toHaveCount(1);
    await page.getByRole('radio', { name: 'All' }).click();
    await page.getByLabel('Sort cards').selectOption('alpha');
    await expect(page.getByTestId('card-row').first()).toContainText('caballo');

    // Global search finds the set by a term.
    await page.getByLabel('Search study sets').fill('oveja');
    await expect(page.getByRole('option', { name: /Spanish animals/ })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(setUrl);

    // Duplicate, then delete the copy.
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Duplicate' }).click();
    await expect(page.getByRole('heading', { name: 'Spanish animals (copy)' })).toBeVisible();
    await page.goto('#/sets');
    await expect(page.getByTestId('set-card')).toHaveCount(2);
    await page.getByTestId('set-card').filter({ hasText: '(copy)' }).click();
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete set' }).click();
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/sets$/);
    await expect(page.getByTestId('set-card')).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId('set-card')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('export a set as JSON and CSV, and re-import the JSON', async ({ page }, testInfo) => {
    const mitochondria = {
      id: 'c_1',
      term: 'Mitochondria',
      definition: 'Organelles that release energy from food, by respiration.',
      example: 'Muscle cells contain many mitochondria.',
      sourcePage: 1,
      createdAt: 1,
    };
    const dna = { id: 'c_2', term: 'Deoxyribonucleic acid', definition: 'Carries genes.', alternates: ['DNA'], starred: true, createdAt: 1 };
    await seed(page, { sets: [{ id: 's_bio', title: 'Cell Biology', description: '', createdAt: 1, updatedAt: 1, cards: [mitochondria, dna] }] });
    await page.goto('#/sets/s_bio');
    await page.getByRole('button', { name: 'More actions' }).click();
    const [jsonDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export JSON' }).click(),
    ]);
    const jsonPath = testInfo.outputPath('set.json');
    await jsonDownload.saveAs(jsonPath);
    const exported = JSON.parse(readFileSync(jsonPath, 'utf8'));
    expect(exported.format).toBe('recall-study-sets');
    expect(exported.sets[0].cards).toHaveLength(2);

    await page.getByRole('button', { name: 'More actions' }).click();
    const [csvDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('menuitem', { name: 'Export CSV' }).click(),
    ]);
    const csvPath = testInfo.outputPath('set.csv');
    await csvDownload.saveAs(csvPath);
    const [header, ...rows] = readFileSync(csvPath, 'utf8').trimEnd().split('\r\n');
    expect(header).toBe('﻿term,definition,example,source_page,starred,also_accept');
    expect(rows).toEqual([
      'Mitochondria,"Organelles that release energy from food, by respiration.",Muscle cells contain many mitochondria.,1,,',
      'Deoxyribonucleic acid,Carries genes.,,,yes,DNA',
    ]);

    // Re-importing creates a separate copy instead of overwriting.
    await page.goto('#/sets');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import JSON' }).click();
    await (await chooser).setFiles(jsonPath);
    await expect(page.getByText('Imported 1 study set')).toBeVisible();
    await expect(page.getByTestId('set-card')).toHaveCount(2);
  });

  test('deleting a set also deletes its progress and source PDF', async ({ page }) => {
    await importPdf(page);
    await page.getByTestId('save-set').click();
    await expect(page).toHaveURL(/#\/sets\/s_/);
    const setUrl = page.url();
    await page.getByTestId('mode-flashcards').click();
    await page.getByRole('button', { name: 'Know it' }).click();
    await expect(page.getByTestId('flashcard-progress')).toHaveText('2 of 11');
    await page.goto(setUrl);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete set' }).click();
    await expect(page.getByRole('dialog')).toContainText('stored source PDF');
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/sets$/);
    await page.goto('#/upload');
    await expect(page.getByText('Recent imports')).toHaveCount(0);
    await page.goto('#/settings');
    await expect(page.getByText('No PDF files are stored.')).toBeVisible();
    await page.goto('#/progress');
    await expect(page.getByTestId('progress-stats')).toContainText('Cards studied0');
  });

  test('back up everything, clear all data, and restore it', async ({ page }, testInfo) => {
    const setId = await seedSet(page, 'Spanish', SPANISH);
    await page.goto(`#/study/flashcards?set=${setId}`);
    await answerRound(page, '2122');

    await page.goto('#/settings');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-all').click()]);
    const backupPath = testInfo.outputPath('backup.json');
    await download.saveAs(backupPath);
    const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
    expect(backup.format).toBe('recall-study-backup');
    expect(backup.progress).toHaveLength(4);
    expect(backup.sessions).toHaveLength(1);

    await page.getByTestId('clear-all').click();
    await expect(page.getByTestId('confirm-ok')).toBeDisabled();
    await page.locator('#confirm-text').fill('DELETE');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByText('All local data deleted')).toBeVisible();
    await page.reload();
    await page.goto('#/');
    await expect(page.getByText('Welcome to Recall')).toBeVisible();

    await page.goto('#/settings');
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('import-backup').click();
    await (await chooser).setFiles(backupPath);
    await page.getByTestId('import-merge').click();
    await expect(page.getByText('Imported 1 study set')).toBeVisible();
    await page.goto('#/progress');
    await expect(page.getByTestId('progress-stats')).toContainText('Cards studied4');
    await expect(page.getByTestId('progress-stats')).toContainText('Overall accuracy75%');
  });

  test('"Replace everything" changes nothing when it fails, and everything when it works', async ({ page }) => {
    const errors = watchErrors(page);
    const replaceEverything = async () => {
      await page.goto('#/settings');
      const chooser = page.waitForEvent('filechooser');
      await page.getByTestId('import-backup').click();
      const buffer = Buffer.from(JSON.stringify(studiedSet('New set', 3)));
      await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer });
      await page.getByRole('button', { name: 'Replace everything' }).click();
      await page.getByTestId('confirm-ok').click();
    };
    /** Sets, progress and history, first as the open app shows them and then as they are stored. */
    const expectLibrary = async (title: string, cards: number) => {
      await page.goto('#/progress');
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(page.getByTestId('progress-stats')).toContainText('Study sets1');
        await expect(page.getByTestId('progress-stats')).toContainText(`Cards studied${cards}`);
        await expect(page.getByTestId('sessions-table').locator('tbody tr')).toHaveText([new RegExp(title)]);
      }
    };

    await seed(page, studiedSet('Old set', 4));
    await page.goto('#/');
    // The history is written last, so the deletes and the new sets have to be undone as well.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'sessions') throw new DOMException('disk full', 'QuotaExceededError');
        return put.apply(this, args);
      };
    });
    await replaceEverything();
    await expect(page.getByText('Import failed')).toBeVisible();
    await expectLibrary('Old set', 4);

    await replaceEverything();
    await expect(page.getByText('Imported 1 study set')).toBeVisible();
    await expectLibrary('New set', 3);
    expect(errors).toEqual([]);
  });

  test('invalid import files show an error', async ({ page }, testInfo) => {
    const bad = testInfo.outputPath('bad.json');
    writeFileSync(bad, '{"not": "a backup"}');
    await page.goto('#/sets');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import JSON' }).click();
    await (await chooser).setFiles(bad);
    await expect(page.getByText('No study sets were found in this file.')).toBeVisible();
  });

  test('the theme choice survives a reload', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('#/settings');
    await page.getByRole('radio', { name: 'Dark' }).click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByRole('radio', { name: 'Light' }).click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    expect(errors).toEqual([]);
  });
});
