// FLOWS.md › 6. Quiz: today's set of cards, results, and the streak.

import { test, expect } from './support/test';
import type { Locator, Page } from '@playwright/test';
import { buildCard, type QuizCard } from '@/lib/quiz';

/** Which of the deck's cards is on screen: the one whose answer options match. */
async function shownCard(set: Locator, deck: QuizCard[]): Promise<QuizCard> {
  const labels = await set.getByRole('group', { name: 'Answers' }).getByRole('button').allInnerTexts();
  const card = deck.find(c => c.options.every((o, i) => labels[i]?.includes(o)));
  if (!card) throw new Error(`No card in the deck has the options ${labels.join(' | ')}`);
  return card;
}

const tile = (page: Page) => page.getByRole('region', { name: 'Quiz', exact: true });
const answers = (within: Locator) => within.getByRole('group', { name: 'Answers' }).getByRole('button');

test('happy path: answer on the Today tile, go on with the set and see the results @mobile', async ({ page, api }) => {
  await page.goto('/');
  // The first question is on the tile itself. Miss it: the right answer shows and the miss is saved
  const [first] = api.quizCards;
  await expect(tile(page).getByRole('img', { name: '0 of 5 answered, 0 right' })).toBeVisible();
  await answers(tile(page)).nth((first.answer + 1) % first.options.length).click();
  await expect(tile(page).getByRole('status')).toContainText(`The answer is ${first.options[first.answer]}`);
  await expect(tile(page).getByRole('img', { name: '1 of 5 answered, 0 right' })).toBeVisible();
  await tile(page).getByRole('button', { name: 'Next' }).click();

  // The rest of the set, all right. The miss comes back once at the end, so it's one card longer
  const set = page.getByRole('region', { name: "Today's set" });
  const total = api.quizCards.length + 1;
  for (let i = 1; i < total; i++) {
    await expect(set.getByText(`${i + 1} of ${total}`, { exact: true })).toBeVisible();
    const card = await shownCard(set, api.quizCards);
    if (i < total - 1) expect(card.key).not.toBe(first.key);
    await answers(set).nth(card.answer).click();
    await expect(set.getByRole('status')).toContainText('Right.');
    await page.getByRole('button', { name: i === total - 1 ? /^See results/ : /^Next/ }).click();
  }

  await expect(page.getByText(`${api.quizCards.length - 1} right on the first try`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To go over' })).toBeVisible();
  // Every card's first answer was saved once, and the finished day with the whole set's score
  expect(api.callsTo('POST /api/quiz').filter(c => c.body.key)).toHaveLength(api.quizCards.length);
  await expect.poll(() => api.callsTo('POST /api/quiz').find(c => c.body.finished)?.body.finished).toEqual({ cards: 5, correct: 4 });
  await page.getByRole('button', { name: 'Done' }).click();
});

test('the last question of the set, answered on the tile, goes straight to the results', async ({ page, api }) => {
  const [last, ...rest] = api.quizCards;
  api.quizAnswers = rest.map(card => ({ card, right: true }));
  api.quizCards = [last];
  await page.goto('/');
  await answers(tile(page)).nth(last.answer).click();
  await expect(tile(page).getByRole('img', { name: '5 of 5 answered, 5 right' })).toBeVisible();
  await tile(page).getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('All right. Nice work.')).toBeVisible();
  await expect.poll(() => api.callsTo('POST /api/quiz').some(c => c.body.finished)).toBe(true);
});

test('a listening question on the tile: play it, then tap the piano key @mobile', async ({ page, api }) => {
  api.quizCards = ['hear:note:Gb', 'hear:note:G'].map(k => buildCard(k)!);
  await page.goto('/');
  await tile(page).getByRole('button', { name: 'Play it' }).click();
  await expect(answers(tile(page))).toHaveCount(12);
  await answers(tile(page)).filter({ hasText: 'F#/Gb' }).click();
  await expect(tile(page).getByRole('status')).toHaveText('Correct: F#/Gb');
  expect(api.callsTo('POST /api/quiz')[0].body).toMatchObject({ key: 'hear:note:Gb', right: true });
});

test('a set with no question small enough for the tile offers Start; number keys answer', async ({ page, api }) => {
  api.quizCards = ['seqp:read:ii-v-i-major:Eb', 'seqp:read:iii-vi-ii-v:Bb'].map(k => buildCard(k)!);
  await page.goto('/');
  await tile(page).getByRole('button', { name: 'Start' }).click();
  const set = page.getByRole('region', { name: "Today's set" });
  await expect(set.getByText('1 of 2')).toBeVisible();
  await page.keyboard.press(String(api.quizCards[0].answer + 1));
  await expect(set.getByRole('status')).toContainText('Right.');
  // Enter goes on to the next card, Escape closes the set
  await page.keyboard.press('Enter');
  await expect(set.getByText('2 of 2')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(set).toBeHidden();
});

test('done for today: the tile shows the score and offers the miss again', async ({ page, api }) => {
  api.quizAnswers = api.quizCards.map((card, i) => ({ card, right: i < 4 }));
  api.quizDone = true;
  await page.goto('/');
  await expect(tile(page).getByText('of 5 right')).toBeVisible();
  await expect(tile(page).getByRole('group', { name: 'Answers' })).toHaveCount(0);
  await tile(page).getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('region', { name: 'Review misses' }).getByText('1 of 1')).toBeVisible();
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
