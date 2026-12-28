// FLOWS.md › 6. Quiz: today's set of cards, results, and the streak.

import { test, expect } from './support/test';
import type { Locator, Page } from '@playwright/test';
import { buildCard, type QuizCard } from '@/lib/quiz';

const tile = (page: Page) => page.getByRole('region', { name: 'Quiz', exact: true });
const answers = (within: Locator) => within.getByRole('group', { name: 'Answers' }).getByRole('button');

/** A listening question's answers are locked until you play it. */
async function listen(within: Locator, card: QuizCard) {
  if (!card.audio) return;
  await expect(within.getByRole('group', { name: /Answers|Notes/ }).getByRole('button').first()).toBeDisabled();
  await within.getByRole('button', { name: 'Play it' }).click();
}

const saved = (api: { callsTo: (r: string) => { body: Record<string, unknown> }[] }) => api.callsTo('POST /api/quiz').filter(c => c.body.key);

test('happy path: the whole set runs in the tile, then the score, then again @mobile', async ({ page, api }) => {
  await page.goto('/');
  await expect(tile(page).getByRole('img', { name: '0 of 5 answered, 0 right' })).toBeVisible();
  // Miss the first question, get the other four right
  for (const [i, card] of api.quizCards.entries()) {
    await listen(tile(page), card);
    await answers(tile(page)).nth(i ? card.answer : (card.answer + 1) % card.options.length).click();
    await expect(tile(page).getByRole('status')).toHaveText(`${i ? 'Correct: ' : 'The answer is '}${card.options[card.answer]}`);
    await expect(tile(page).getByRole('img', { name: `${i + 1} of 5 answered, ${i} right` })).toBeVisible();
    await tile(page).getByRole('button', { name: i < 4 ? 'Next' : 'Finish' }).click();
  }
  await expect(tile(page).getByText('of 5 right')).toBeVisible();
  // Every first answer is saved once, and the finished day with the whole set's score
  expect(saved(api)).toHaveLength(5);
  await expect.poll(() => api.callsTo('POST /api/quiz').find(c => c.body.finished)?.body.finished).toEqual({ cards: 5, correct: 4 });

  // Try again starts the same set over, in the tile. It's practice: nothing more is saved
  await tile(page).getByRole('button', { name: 'Try again' }).click();
  for (const card of api.quizCards) {
    await listen(tile(page), card);
    await answers(tile(page)).nth(card.answer).click();
    await tile(page).getByRole('button', { name: /Next|Finish/ }).click();
  }
  await expect(tile(page).getByRole('img', { name: '5 of 5 answered, 5 right' })).toBeVisible();
  expect(api.callsTo('POST /api/quiz')).toHaveLength(6);
});

test('answered some earlier today: the tile carries on from there', async ({ page, api }) => {
  const [last, ...rest] = api.quizCards;
  api.quizAnswers = rest.map(card => ({ card, right: true }));
  api.quizCards = [last];
  await page.goto('/');
  await listen(tile(page), last);
  await answers(tile(page)).nth(last.answer).click();
  await expect(tile(page).getByRole('img', { name: '5 of 5 answered, 5 right' })).toBeVisible();
  await tile(page).getByRole('button', { name: 'Finish' }).click();
  await expect.poll(() => api.callsTo('POST /api/quiz').find(c => c.body.finished)?.body.finished).toEqual({ cards: 5, correct: 5 });
});

test('a listening question on the tile: the piano keys unlock once you play it @mobile', async ({ page, api }) => {
  api.quizCards = ['hear:note:Gb', 'hear:note:G'].map(k => buildCard(k)!);
  await page.goto('/');
  await expect(answers(tile(page))).toHaveCount(12);
  await listen(tile(page), api.quizCards[0]);
  await answers(tile(page)).filter({ hasText: 'F#' }).click();
  await expect(tile(page).getByRole('status')).toHaveText('Correct: F#');
  expect(api.callsTo('POST /api/quiz')[0].body).toMatchObject({ key: 'hear:note:Gb', right: true });
  // The next one is locked again
  await tile(page).getByRole('button', { name: 'Next' }).click();
  await expect(answers(tile(page)).first()).toBeDisabled();
});

test('the Quiz tab: a miss comes back at the end; keys answer, go on and close', async ({ page, api }) => {
  api.quizCards = ['seqp:read:ii-v-i-major:Eb', 'seqp:read:iii-vi-ii-v:Bb'].map(k => buildCard(k)!);
  const [first, second] = api.quizCards;
  await page.goto('/?view=quiz');
  await expect(page.getByRole('heading', { name: /^2 cards/ })).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).first().click();
  const set = page.getByRole('region', { name: "Today's set" });
  await expect(set.getByText('1 of 2')).toBeVisible();
  await page.keyboard.press(String(((first.answer + 1) % 4) + 1));
  // Enter goes on to the next card, Escape closes the set
  await page.keyboard.press('Enter');
  await expect(set.getByText('2 of 3')).toBeVisible();
  await page.keyboard.press(String(second.answer + 1));
  await expect(set.getByRole('status')).toContainText('Right.');
  await page.keyboard.press('Enter');
  await expect(set.getByText('3 of 3')).toBeVisible();
  await page.keyboard.press(String(first.answer + 1));
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 right on the first try')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To go over' })).toBeVisible();
  await expect.poll(() => api.callsTo('POST /api/quiz').find(c => c.body.finished)?.body.finished).toEqual({ cards: 2, correct: 1 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Close quiz' })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Quiz', exact: true })).toBeVisible();
});

test('the Quiz tab is as wide as the Library, and so is a round @mobile', async ({ page }) => {
  const edges = async (l: Locator) => {
    const b = (await l.boundingBox())!;
    return { left: Math.round(b.x), right: Math.round(b.x + b.width) };
  };
  await page.goto('/?view=foundations');
  const library = await edges(page.getByRole('heading', { name: 'Library', exact: true }));
  await page.goto('/?view=quiz');
  await expect(page.getByRole('heading', { name: /^5 cards/ })).toBeVisible();
  expect(await edges(page.getByRole('heading', { name: 'Quiz', exact: true }))).toEqual(library);
  await page.getByRole('region', { name: "Today's set" }).getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('1 of 5')).toBeVisible();
  expect(await edges(page.getByRole('region', { name: "Today's set" }))).toEqual(library);
});

test('practice by type: pick how many cards, then Start on a type', async ({ page, api }) => {
  await page.goto('/?view=quiz');
  await page.getByRole('radio', { name: '10 cards' }).click();
  await page.getByRole('region', { name: 'Ear' }).getByRole('button', { name: 'Start' }).click();
  await expect(page.getByText('1 of 5')).toBeVisible();
  const asked = new URLSearchParams(api.callsTo('GET /api/quiz').at(-1)!.search);
  expect([asked.get('section'), asked.get('count')]).toEqual(['ear', '10']);
});

test('the Quiz tab: a listening question takes no answer, tapped or typed, until you play it', async ({ page, api }) => {
  api.quizCards = [buildCard('seqp:hear:ii-v-i-major:Eb')!];
  const [card] = api.quizCards;
  await page.goto('/?view=quiz');
  const start = page.getByRole('region', { name: "Today's set" }).getByRole('button', { name: 'Start' });
  await start.click();
  const set = page.getByRole('region', { name: "Today's set" });
  await expect(answers(set).first()).toBeDisabled();
  await page.keyboard.press(String(card.answer + 1));
  await expect(set.getByRole('status')).toHaveCount(0);
  await set.getByRole('button', { name: 'Slower' }).click();
  await page.keyboard.press(String(card.answer + 1));
  await expect(set.getByRole('status')).toContainText('Right.');
});

test('done for today: the tile shows the score, and Try again starts the whole set over', async ({ page, api }) => {
  api.quizAnswers = api.quizCards.map((card, i) => ({ card, right: i < 4 }));
  api.quizCards = [];
  api.quizDone = true;
  await page.goto('/');
  await expect(tile(page).getByText('of 5 right')).toBeVisible();
  await expect(tile(page).getByRole('group', { name: 'Answers' })).toHaveCount(0);
  await tile(page).getByRole('button', { name: 'Try again' }).click();
  await expect(tile(page).getByRole('img', { name: '0 of 5 answered, 0 right' })).toBeVisible();
  await listen(tile(page), api.quizAnswers[0].card);
  await expect(answers(tile(page)).first()).toBeEnabled();
});

test('error: the tile shows why the quiz could not load', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/quiz', { status: 500, body: { error: 'Could not load the quiz' } });
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Quiz' }).getByText('Could not load the quiz')).toBeVisible();
});

test('error: the Quiz page shows why it could not load', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/quiz', { status: 500, body: { error: 'Could not load the quiz' } });
  await page.goto('/?view=quiz');
  await expect(page.getByText('Could not load the quiz').first()).toBeVisible();
});
