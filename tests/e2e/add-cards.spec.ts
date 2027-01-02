import type { Page } from '@playwright/test';
import type { StudySet } from '../../src/types';
import { expect, seed, test } from './helpers';

// The empty row at the top of a set: Return finishes a card, and the next one can be written at once.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, contextOptions: { reducedMotion: 'no-preference' } });

const WORDS: [string, string][] = [
  ['perro', 'dog'],
  ['gato', 'cat'],
  ['pájaro', 'bird'],
];
const now = Date.now();
const makeSet = (pairs = WORDS, id = 'a'): StudySet => ({
  id,
  title: 'Animals',
  subject: '',
  description: '',
  createdAt: now,
  updatedAt: now,
  cards: pairs.map(([term, definition], i) => ({ id: `${id}${i}`, term, definition, createdAt: now + i })),
});

const term = (page: Page) => page.getByLabel('Term of the new card');
const meaning = (page: Page) => page.getByLabel('Meaning of the new card');
const row = (page: Page) => page.getByTestId('add-row');
const undo = (page: Page) => row(page).getByRole('button', { name: 'Undo' });
const firstCards = (page: Page) => page.getByTestId('card-row').locator('.grid > p');

/** The cards as they are stored, in their order. */
const stored = (page: Page, id = 'a') =>
  page.evaluate(
    (id) =>
      new Promise<{ term: string; definition: string; starred?: boolean }[]>((resolve) => {
        const open = indexedDB.open('recall-study');
        open.onsuccess = () => {
          const get = open.result.transaction('sets').objectStore('sets').get(id);
          get.onsuccess = () => {
            open.result.close();
            resolve((get.result as StudySet).cards);
          };
        };
      }),
    id,
  );
const terms = async (page: Page) => (await stored(page)).map((c) => c.term);

async function open(page: Page, set = makeSet()) {
  await seed(page, { sets: [set] });
  await page.goto('#/sets/a');
  await expect(page.getByRole('heading', { name: 'Animals' })).toBeVisible();
}
async function write(page: Page, a: string, b: string) {
  await term(page).fill(a);
  await page.keyboard.press('Enter');
  await expect(meaning(page)).toBeFocused();
  await page.keyboard.type(b);
  await page.keyboard.press('Enter');
}
/** Pastes into the term field, as the browser does it. */
const paste = (page: Page, text: string) =>
  term(page).evaluate((el: HTMLTextAreaElement, text) => {
    el.focus();
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    if (el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))) document.execCommand('insertText', false, text);
  }, text);

test('card after card with Return, each at the top, each with its Undo', async ({ page }) => {
  await open(page);
  await page.getByTestId('add-cards').click();
  await expect(term(page)).toBeFocused();
  await write(page, 'zorro', 'fox');
  await expect(term(page)).toBeFocused();
  await expect(term(page)).toHaveValue('');
  await write(page, 'oso', 'bear');
  await expect(firstCards(page)).toHaveText(['oso', 'zorro', 'perro', 'gato', 'pájaro']);
  await expect(row(page)).toContainText('2 added');
  await page.keyboard.press('Enter'); // an empty row adds nothing
  await term(page).fill('mono');
  await page.getByTestId('add-plus').click(); // half a card neither
  await expect(meaning(page)).toBeFocused();
  await expect(page.getByTestId('card-row')).toHaveCount(5);
  await term(page).fill('');

  await undo(page).click();
  await expect(firstCards(page)).toHaveText(['zorro', 'perro', 'gato', 'pájaro']);
  await expect(term(page)).toHaveValue('oso'); // back on the row, to change it
  await expect(meaning(page)).toHaveValue('bear');
  await undo(page).click();
  await expect(term(page)).toHaveValue('oso'); // and not written over by the next Undo
  await expect.poll(() => terms(page)).toEqual(['perro', 'gato', 'pájaro']);
  await expect(undo(page)).toHaveCount(0);

  await page.reload();
  await expect(firstCards(page)).toHaveText(['perro', 'gato', 'pájaro']);
});

test('new cards come first in a round, in the export and in the editor', async ({ page }) => {
  await open(page);
  await write(page, 'zorro', 'fox');
  await expect.poll(() => terms(page)).toEqual(['zorro', 'perro', 'gato', 'pájaro']);
  await page.getByTestId('mode-flashcards').click();
  await expect(page.getByTestId('flashcard-front')).toContainText('zorro');
  await expect(page.getByTestId('flashcard-progress')).toHaveText('1 of 4');
  await page.goto('#/sets/a/edit');
  await expect(page.locator('textarea[id^="term-"]').first()).toHaveValue('zorro');
  await page.goto('#/sets/a');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Export CSV' }).click();
  const chunks: Buffer[] = [];
  for await (const chunk of await (await download).createReadStream()) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).toString().split(/\r?\n/)[1]).toMatch(/^zorro,fox/);
});

test('a half-written card is kept, until it is finished or emptied', async ({ page }) => {
  await open(page);
  await term(page).fill('zorro');
  await page.goto('#/sets');
  await expect(row(page)).toHaveCount(0);
  await page.goto('#/sets/a');
  await expect(term(page)).toHaveValue('zorro');
  await expect(page.getByText('Your unfinished card is back')).toBeVisible();
  await meaning(page).fill('fo');
  await page.reload();
  await expect(term(page)).toHaveValue('zorro');
  await expect(meaning(page)).toHaveValue('fo');
  await meaning(page).fill('fox');
  await meaning(page).press('Enter');
  await expect(page.getByTestId('card-row')).toHaveCount(4);
  await page.reload();
  await expect(page.getByTestId('card-row')).toHaveCount(4);
  await expect(term(page)).toHaveValue('');
});

test('a card that is there already is not added twice', async ({ page }) => {
  await open(page);
  await term(page).fill('Perro ');
  await expect(row(page)).toContainText('Already in this set: dog');
  await page.keyboard.press('Enter');
  await page.keyboard.type('dog');
  await page.keyboard.press('Enter');
  await expect(row(page)).toContainText('This card is already in the set.');
  await expect(page.getByTestId('card-row')).toHaveCount(3);
  await meaning(page).fill('hound'); // another meaning is another card
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('card-row')).toHaveCount(4);
});

test('pasted lines become cards in one step', async ({ page }) => {
  await open(page);
  await paste(page, 'zorro\tfox\noso\tbear\nmono\t\nperro\tdog\nlobo\twolf');
  await expect(firstCards(page)).toHaveText(['zorro', 'oso', 'lobo', 'perro', 'gato', 'pájaro']);
  await expect(page.getByText('1 card already in this set. Without a meaning: “mono”.')).toBeVisible();
  await undo(page).click();
  await expect(page.getByTestId('card-row')).toHaveCount(3);
  await expect(term(page)).toHaveValue('');

  await paste(page, 'rana - frog'); // one line can still be changed
  await expect(term(page)).toHaveValue('rana');
  await expect(meaning(page)).toHaveValue('frog');
  await term(page).fill('');
  await meaning(page).fill('');
  await paste(page, 'la rana\nverde'); // just words
  await expect(term(page)).toHaveValue('la rana verde');
  await term(page).fill('rana: frog');
  await term(page).press('Enter');
  await expect(term(page)).toHaveValue('rana');
  await expect(meaning(page)).toHaveValue('frog');
  await expect(page.getByTestId('card-row')).toHaveCount(3);
});

test('Return of a phone keyboard and of a Japanese one', async ({ page }) => {
  await open(page);
  // Some phone keyboards send no key, only a line break.
  await term(page).fill('zorro');
  await term(page).evaluate(() => document.execCommand('insertLineBreak'));
  await expect(meaning(page)).toBeFocused();
  await expect(term(page)).toHaveValue('zorro');
  await meaning(page).fill('fox');
  // Return that picks a word does not finish the card.
  await meaning(page).evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true, isComposing: true })));
  await expect(page.getByTestId('card-row')).toHaveCount(3);
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('or a vixen');
  await expect(meaning(page)).toHaveValue('fox\nor a vixen');
  await meaning(page).evaluate(() => document.execCommand('insertLineBreak'));
  await expect(page.getByTestId('card-row')).toHaveCount(4);
  await expect.poll(async () => (await stored(page))[0].definition).toBe('fox\nor a vixen');
});

test('in a sorted or filtered list the new card stays in sight until the list changes', async ({ page }) => {
  await open(page);
  await page.getByLabel('Sort cards').selectOption('alpha');
  await write(page, 'zorro', 'fox');
  await expect(firstCards(page)).toHaveText(['zorro', 'gato', 'pájaro', 'perro']);
  await page.getByLabel('Search cards in this set').fill('r');
  await expect(firstCards(page)).toHaveText(['pájaro', 'perro', 'zorro']);
  await write(page, 'oso', 'bear');
  await expect(firstCards(page).first()).toHaveText('oso');
  await page.getByLabel('Search cards in this set').fill('');
  await expect(firstCards(page)).toHaveText(['gato', 'oso', 'pájaro', 'perro', 'zorro']);
});

test('a star and a new card in the same moment are both saved', async ({ page }) => {
  await open(page);
  await term(page).fill('zorro');
  await meaning(page).fill('fox');
  await page.evaluate(() => {
    (document.querySelector('[aria-label="Star gato"]') as HTMLElement).click();
    (document.querySelector('[data-testid=add-plus]') as HTMLElement).click();
  });
  await expect(page.getByRole('button', { name: 'Unstar gato' })).toBeVisible();
  await expect(page.getByTestId('card-row')).toHaveCount(4);
  await expect.poll(async () => (await stored(page)).map((c) => `${c.term}${c.starred ? '*' : ''}`)).toEqual(['zorro', 'perro', 'gato*', 'pájaro']);
});

test('a card that cannot be saved comes back onto the row', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('disk full', 'QuotaExceededError');
    };
  });
  await write(page, 'zorro', 'fox');
  await expect(page.getByText('Could not save the card')).toBeVisible();
  await expect(page.getByTestId('card-row')).toHaveCount(3);
  await expect(term(page)).toHaveValue('zorro');
  await expect(meaning(page)).toHaveValue('fox');
});

test('unsaved edits in the editor stay, with the new card', async ({ page }) => {
  await open(page);
  await page.goto('#/sets/a/edit');
  await page.locator('#title').fill('Animals, better');
  await page.goto('#/sets/a');
  await write(page, 'zorro', 'fox');
  await expect(page.getByTestId('card-row')).toHaveCount(4);
  await page.goto('#/sets/a/edit');
  await expect(page.locator('#title')).toHaveValue('Animals, better');
  await expect(page.locator('textarea[id^="term-"]').first()).toHaveValue('zorro');
  await page.getByTestId('save-editor').click();
  await expect(page.getByRole('heading', { name: 'Animals, better' })).toBeVisible();
  await expect(firstCards(page)).toHaveText(['zorro', 'perro', 'gato', 'pájaro']);
});

test('the first card of an empty set, without the page moving away', async ({ page }) => {
  await open(page, makeSet([]));
  await expect(page.getByText('This set has no cards')).toBeVisible();
  await page.getByRole('button', { name: 'Add cards' }).click();
  await expect(term(page)).toBeFocused();
  await page.waitForTimeout(400);
  const top = (await row(page).boundingBox())!.y;
  await write(page, 'zorro', 'fox');
  await expect(page.getByTestId('card-row')).toHaveCount(1);
  expect((await row(page).boundingBox())!.y).toBe(top);
  await expect(page.getByTestId('mode-flashcards')).toBeVisible();
});

test('hundreds of cards, and long words on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await open(page, makeSet(Array.from({ length: 400 }, (_, i) => [`word ${i}`, `meaning ${i}`])));
  const long = 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft';
  await page.getByTestId('add-cards').click();
  await write(page, long, `${long} ${long}`);
  await expect(firstCards(page).first()).toHaveText(long);
  await expect(page.getByTestId('card-row')).toHaveCount(401);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
