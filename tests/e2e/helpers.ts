import { expect, test as base, type Page } from '@playwright/test';
import type { CardProgress, StudySession, StudySet } from '../../src/types';

export { expect };

/**
 * The streak celebration opens over the first results screen of each day. Most tests are not
 * about it, so they start with it marked as already shown; streak tests opt back in with
 * `test.use({ showStreakCelebration: true })`.
 */
export const test = base.extend<{ showStreakCelebration: boolean }>({
  showStreakCelebration: [false, { option: true }],
  page: async ({ page, showStreakCelebration }, use) => {
    if (!showStreakCelebration) {
      await page.addInitScript(() => {
        const d = new Date();
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        try {
          localStorage.setItem('recall:streak-celebrated', JSON.stringify(key));
        } catch {
          /* storage blocked */
        }
      });
    }
    await use(page);
  },
});

export const fixture = (name: string) => `tests/fixtures/${name}`;

/** Upload a fixture PDF and wait for the extraction review screen. */
export async function importPdf(page: Page, file = 'vocab-notes.pdf') {
  await page.goto('#/upload');
  await page.getByTestId('file-input').setInputFiles(fixture(file));
  await expect(page).toHaveURL(/#\/upload\/imp_/);
  await expect(page.getByTestId('entry-row').first()).toBeVisible();
}

export const SPANISH: [string, string][] = [
  ['perro', 'dog'],
  ['gato', 'cat'],
  ['pájaro', 'bird'],
  ['caballo', 'horse'],
];

/**
 * Writes a library straight into the browser's database, so a test starts from the state it needs
 * without clicking through the editor or the backup import; those have their own tests. This is
 * version 1 of the database in src/lib/db.ts, which the app has to keep opening.
 */
export async function seed(page: Page, rows: { sets: StudySet[]; progress?: CardProgress[]; sessions?: StudySession[] }) {
  await page.route('**/seed', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto('seed');
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('recall-study', 1);
        open.onerror = () => reject(open.error);
        open.onupgradeneeded = () => {
          const db = open.result;
          for (const store of ['sets', 'sessions', 'imports', 'files']) db.createObjectStore(store, { keyPath: 'id' });
          db.createObjectStore('progress', { keyPath: 'cardId' }).createIndex('bySet', 'setId');
          open.transaction!.objectStore('sessions').createIndex('byStart', 'startedAt');
        };
        open.onsuccess = () => {
          const tx = open.result.transaction(Object.keys(rows), 'readwrite');
          for (const [store, values] of Object.entries(rows)) for (const value of values) tx.objectStore(store).put(value);
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => {
            open.result.close();
            resolve();
          };
        };
      }),
    rows,
  );
}

/** Seeds one set with these cards. Returns the set id. */
export async function seedSet(page: Page, title: string, pairs: [string, string][]): Promise<string> {
  const createdAt = Date.now();
  const cards = pairs.map(([term, definition], i) => ({ id: `c_seed${i}`, term, definition, createdAt }));
  await seed(page, { sets: [{ id: 's_seed', title, description: '', createdAt, updatedAt: createdAt, cards }] });
  return 's_seed';
}

/**
 * Answers every card of a flashcards round: '2' is "Know it", '1' is "Still learning". The first
 * answer uses the button, because a card is visible slightly before the app listens for keys.
 */
export async function answerRound(page: Page, answers: string) {
  await page.getByRole('button', { name: answers[0] === '2' ? 'Know it' : 'Still learning' }).click();
  for (const key of answers.slice(1)) await page.keyboard.press(key);
  await expect(page.getByTestId('flashcards-summary')).toBeVisible();
}

/** Collect uncaught errors and failed same-origin requests during a test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    if (r.url().startsWith('http://localhost')) errors.push(`requestfailed: ${r.url()}`);
  });
  return errors;
}

/**
 * Elements that stick out past the left or right edge of the screen, reported
 * where the overflow starts (not every descendant). The page clips sideways
 * overflow so phones cannot zoom out, which makes `scrollWidth` useless here;
 * this measures every element's box instead. Content inside a scrolling or
 * clipping box that itself fits (a wide table in a scroller) does not count.
 */
export async function overflowingElements(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const fits = (r: DOMRect) => r.right <= vw + 0.5 && r.left >= -0.5;
    const out: string[] = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || fits(r) || el.closest('.sr-only')) continue;
      let contained = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX) && fits(p.getBoundingClientRect())) {
          contained = true;
          break;
        }
      }
      if (contained) continue;
      if (el.parentElement && el.parentElement !== document.body && !fits(el.parentElement.getBoundingClientRect())) continue;
      const cls = String(el.getAttribute('class') ?? '').split(/\s+/).slice(0, 4).join('.');
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      out.push(`${el.tagName.toLowerCase()}.${cls} "${text}" spans ${Math.round(r.left)} to ${Math.round(r.right)} of ${vw}px`);
    }
    return out;
  });
}

/** A real finger, as the browser sees it: it can scroll the page, and the page can take a movement from it. */
export async function realFinger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', at?: [number, number]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  let place: [number, number] = [0, 0];
  return {
    down: (x: number, y: number) => send('touchStart', (place = [x, y])),
    /** Moves by this much in about `ms`. */
    move: async (dx: number, dy: number, ms = 200) => {
      const [x, y] = place;
      const steps = Math.max(2, Math.round(ms / 16));
      for (let i = 1; i <= steps; i++) {
        await send('touchMove', (place = [x + (dx * i) / steps, y + (dy * i) / steps]));
        await page.waitForTimeout(16);
      }
    },
    up: () => send('touchEnd'),
    cancel: () => send('touchCancel'),
  };
}
