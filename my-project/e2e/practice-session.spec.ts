// FLOWS.md › 3. Practice session: start today's plan, go through each item, rate it and log it.

import { test, expect } from './support/test';
import type { Page } from '@playwright/test';

/** Go through every item, logging the planned minutes (the timer only ran a second or two). */
async function playThrough(page: Page, topics: string[]) {
  for (const [i, topic] of topics.entries()) {
    await expect(page.getByRole('heading', { name: topic, level: 2 })).toBeVisible();
    await page.getByRole('button', { name: i === topics.length - 1 ? 'Done — Finish' : 'Done — Next' }).click();
    await page.getByRole('button', { name: /Log the planned \d+ min/ }).click();
  }
}

async function rateAll(page: Page, topics: string[], stars = 4) {
  for (const topic of topics) {
    await page.getByRole('group', { name: `Rate ${topic}` }).getByRole('button', { name: `${stars} of 5` }).click();
  }
}

const TOPICS = ['Long tones', 'Major scales – all 12 keys', 'Blues licks in F'];

test('happy path: play the plan, rate it, log it', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  await playThrough(page, TOPICS);

  await expect(page.getByText("Log Today's Session").first()).toBeVisible();
  // Can't log until every practised item has a rating
  await expect(page.getByRole('button', { name: 'Log session' })).toBeDisabled();
  await rateAll(page, TOPICS);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved.' })).toBeVisible();

  // Both writes happened, with every item and its rating
  const [notion] = api.callsTo('POST /api/log-session');
  const [history] = api.callsTo('POST /api/session-log');
  expect(notion.body.items.map((i: { topic: string }) => i.topic)).toEqual(TOPICS);
  expect(history.body.items.every((i: { selfRating: number }) => i.selfRating === 4)).toBe(true);

  // Back on Today, the recap shows what you just did
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Long tones')).toBeVisible();
});

test('error: when saving fails you can retry, and only the failed part is sent again', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('POST /api/session-log', { status: 500, body: { error: 'Supabase is down' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await playThrough(page, TOPICS);
  await rateAll(page, TOPICS);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByText(/streak and week chart didn't save/)).toBeVisible();

  api.off('POST /api/session-log');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved.' })).toBeVisible();
  // Notion was written once only: a second write would count the session twice
  expect(api.callsTo('POST /api/log-session')).toHaveLength(1);
  expect(api.callsTo('POST /api/session-log')).toHaveLength(2);
});

test('leaving mid-session asks before throwing work away', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Done — Next' }).click();
  await page.getByRole('button', { name: /Log the planned \d+ min/ }).click();
  await page.getByRole('button', { name: 'Exit session' }).click();
  await expect(page.getByText(/You've practiced 1 of 3 items/)).toBeVisible();

  await page.getByRole('button', { name: 'Keep practicing' }).click();
  await expect(page.getByRole('heading', { name: 'Major scales – all 12 keys', level: 2 })).toBeVisible();

  await page.getByRole('button', { name: 'Exit session' }).click();
  await page.getByRole('button', { name: 'Log what I’ve done' }).or(page.getByRole('button', { name: "Log what I've done" })).click();
  await expect(page.getByText("Log Today's Session").first()).toBeVisible();
});

test('a refresh mid-session offers to resume where you were', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Done — Next' }).click();
  await page.getByRole('button', { name: /Log the planned \d+ min/ }).click();
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
  await page.reload();
  const resume = page.getByRole('button', { name: /Resume session · item 2 of 3/ });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.getByRole('heading', { name: 'Major scales – all 12 keys', level: 2 })).toBeVisible();
});

test('keyboard only: start and move through the session without a mouse', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: 'Start session' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Done — Next' }).focus();
  await page.keyboard.press('Enter');
  const logPlanned = page.getByRole('button', { name: /Log the planned \d+ min/ });
  await logPlanned.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
});

test("a card holding several keys: step through them, and it's logged as one play per key", async ({ page, api }) => {
  const set = {
    notionId: 'routine:assignment:a1:set',
    topic: '1 b3 5 6 b7 · 3 keys',
    minutes: 6,
    why: 'From your teacher. 3 keys today, about 2 min each: C F G.',
    isTechnique: true,
    routine: true,
    part: 'technique',
    key: 'Eb',
    assignment: { id: 'a1', formula: '1 b3 5 6 b7', shape: 'up', howTo: [], keys: ['Eb', 'Ab', 'Bb'] },
  };
  api.on('GET /api/generate-brief', () => ({ body: { ...sampleBriefWith(api.log, set) } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { name: set.topic, level: 2 })).toBeVisible();
  await expect(page.getByText('key 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Next key' }).click();
  await expect(page.getByText('key 2 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Done — Finish' }).click();
  await page.getByRole('button', { name: /Log the planned \d+ min/ }).click();
  await rateAll(page, [set.topic]);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session saved.' })).toBeVisible();

  const [history] = api.callsTo('POST /api/session-log');
  expect(history.body.items.map((i: { id: string; key: string }) => [i.id, i.key])).toEqual([
    ['routine:assignment:a1:Eb', 'Eb'],
    ['routine:assignment:a1:Ab', 'Ab'],
    ['routine:assignment:a1:Bb', 'Bb'],
  ]);
});

/** Today's plan with just one item. */
function sampleBriefWith(log: unknown[], item: object) {
  return { items: [item], totalMinutes: 6, weakestTopic: '', youtube: null, log, repeatWarning: false, coach: null, goalCheck: [] };
}
