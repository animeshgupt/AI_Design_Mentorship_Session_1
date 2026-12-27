// FLOWS.md › 3e. The lick that closes a session.

import { test, expect, practiseTwoMinutes } from './support/test';
import { sampleBrief } from './support/fixtures';
import type { MockApi } from './support/mockApi';

/** A plan with only the lick card, on Impressions in three keys. */
function lickPlan(api: MockApi, id = 'impressions') {
  const brief = sampleBrief([]);
  const lick = { notionId: `routine:lick:${id}`, topic: 'Lick: John Coltrane on Impressions', minutes: 5, why: 'A minor line that leans on the 6th before it comes home.', isTechnique: false, routine: true, part: 'fun', lick: { id, keys: ['Eb', 'Bb', 'Ab'] } };
  api.on('GET /api/generate-brief', { body: { ...brief, weakestTopic: '', items: [lick], totalMinutes: 5 } });
}

test('the lick: hear it, change key, and the log has the keys you stayed on @mobile', async ({ page, api }) => {
  lickPlan(api);
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { name: 'John Coltrane on Impressions', level: 2 })).toBeVisible();

  const keys = page.getByRole('group', { name: "Today's keys" }).getByRole('button');
  await expect(keys).toHaveText(['Dm7', 'Am7', 'Gm7']); // written for alto, never the concert key
  const notes = page.getByRole('img', { name: 'John Coltrane on Impressions, on Dm7' });
  await expect(notes.locator('svg')).toBeVisible();

  await page.getByRole('button', { name: 'Hear it' }).click();
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
  await keys.nth(1).click(); // a new key stops the old one
  await expect(page.getByRole('button', { name: 'Hear it' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'John Coltrane on Impressions, on Am7' }).locator('svg')).toBeVisible();

  await expect(page.getByRole('link', { name: 'Find the recording' })).toHaveAttribute('href', /John%20Coltrane%20Impressions/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing runs off the side').toBe(true);

  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session logged' })).toBeVisible();
  const [history] = api.callsTo('POST /api/session-log');
  expect(history.body.items.map((i: { id: string; key: string }) => [i.id, i.key])).toEqual([['routine:lick:impressions', 'C']]);
});

test('a lick the app no longer has says so', async ({ page, api }) => {
  lickPlan(api, 'gone');
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText("This lick isn't in the app any more.")).toBeVisible();
});
