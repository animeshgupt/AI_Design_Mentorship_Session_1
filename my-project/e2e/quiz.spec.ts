// FLOWS.md › 6. Quiz: today's set of cards, results, and the streak.

import { test, expect } from './support/test';
import type { Locator } from '@playwright/test';
import type { QuizCard } from '@/lib/quiz';

/** Which of the deck's cards is on screen: the one whose answer options match. */
async function shownCard(set: Locator, deck: QuizCard[]): Promise<QuizCard> {
  const labels = await set.getByRole('group', { name: 'Answers' }).getByRole('button').allInnerTexts();
  const card = deck.find(c => c.options.every((o, i) => labels[i]?.includes(o)));
  if (!card) throw new Error(`No card in the deck has the options ${labels.join(' | ')}`);
  return card;
}

test('happy path: take today\'s set from the Today tile and see the results @mobile', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'Quiz' }).getByRole('button', { name: 'Start' }).click();
  const set = page.getByRole('region', { name: "Today's set" });
  await expect(set).toBeVisible();

  // Answer each card: the first one wrong, the rest right. A miss comes back once at the end of
  // the set, so the set is one card longer than the deck
  const total = api.quizCards.length + 1;
  for (let i = 0; i < total; i++) {
    await expect(set.getByText(new RegExp(`^${i + 1} of \\d+$`))).toBeVisible();
    const card = await shownCard(set, api.quizCards);
    const pick = i === 0 ? (card.answer + 1) % card.options.length : card.answer;
    await set.getByRole('group', { name: 'Answers' }).getByRole('button').nth(pick).click();
    await expect(set.getByRole('status')).toContainText(i === 0 ? 'Not quite' : 'Right.');
    await page.getByRole('button', { name: i === total - 1 ? /^See results/ : /^Next/ }).click();
  }

  await expect(page.getByText(`${api.quizCards.length - 1} right on the first try`)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'To go over' })).toBeVisible();
  // Every answer and the finished day were saved
  expect(api.callsTo('POST /api/quiz').filter(c => c.body.key)).toHaveLength(api.quizCards.length);
  expect(api.callsTo('POST /api/quiz').some(c => c.body.finished)).toBe(true);
  await page.getByRole('button', { name: 'Done' }).click();
});

test('keyboard only: answer with the number keys', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('region', { name: 'Quiz' }).getByRole('button', { name: 'Start' }).click();
  const set = page.getByRole('region', { name: "Today's set" });
  await expect(set.getByText('1 of 5')).toBeVisible();
  await page.keyboard.press(String(api.quizCards[0].answer + 1));
  await expect(set.getByRole('status')).toContainText('Right.');
  // Enter goes on to the next card, Escape closes the set
  await page.keyboard.press('Enter');
  await expect(set.getByText('2 of 5')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(set).toBeHidden();
});

test('done for today: the tile says so and offers no Start', async ({ page, api }) => {
  api.quizDone = true;
  await page.goto('/');
  const tile = page.getByRole('region', { name: 'Quiz' });
  await expect(tile.getByText('Done')).toBeVisible();
  await expect(tile.getByRole('button', { name: 'Start' })).toHaveCount(0);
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
