// FLOWS.md › 2. Today's plan: it builds itself when you open the app, you adjust it, and it
// survives a refresh.

import { test, expect } from './support/test';
import { daysAgoKey, sampleBrief, todayKey } from './support/fixtures';

const session = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Session', exact: true });

test('happy path: the plan builds itself and you can adjust it', async ({ page, api }) => {
  await page.goto('/');
  const tile = session(page);
  await expect(tile.getByRole('heading', { name: 'Long tones' })).toBeVisible();
  await expect(tile.getByText('3 items')).toBeVisible();
  await expect(tile.getByText(/^20\s*min$/)).toBeVisible();

  // More minutes on one item: the total follows
  await tile.getByRole('button', { name: 'Increase minutes for Long tones' }).click();
  await expect(tile.getByText(/^21\s*min$/)).toBeVisible();

  // Remove an item
  await tile.getByRole('button', { name: 'Remove Blues licks in F' }).click();
  await expect(tile.getByRole('heading', { name: 'Blues licks in F' })).toHaveCount(0);
  await expect(tile.getByText('2 items')).toBeVisible();

  // The edited plan is kept on refresh, without asking Claude again
  const builds = api.callsTo('GET /api/generate-brief').length;
  await page.reload();
  await expect(session(page).getByText('2 items')).toBeVisible();
  expect(api.callsTo('GET /api/generate-brief').length).toBe(builds);
});

test('regenerate asks for a fresh plan', async ({ page, api }) => {
  await page.goto('/');
  await expect(session(page).getByText('3 items')).toBeVisible();
  await session(page).getByRole('button', { name: 'Regenerate' }).click();
  await expect.poll(() => api.callsTo('GET /api/generate-brief').length).toBe(2);
  await expect(session(page).getByText('3 items')).toBeVisible();
});

test('goals sit above the session, and Regenerate and Start session are side by side @mobile', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone has the session bar instead (session-bar.spec.ts)');
  await page.goto('/');
  const start = await session(page).getByRole('button', { name: 'Start session' }).boundingBox();
  const again = await session(page).getByRole('button', { name: 'Regenerate' }).boundingBox();
  const goals = await page.getByRole('region', { name: 'Goals' }).boundingBox();
  const tile = await session(page).boundingBox();
  expect(goals!.y + goals!.height).toBeLessThanOrEqual(tile!.y);
  expect(again!.y).toBe(start!.y);
  expect(again!.height).toBe(start!.height);
  expect(start!.x - (again!.x + again!.width)).toBeLessThanOrEqual(12);
});

test('loading: a placeholder shows while the plan is built', async ({ page, api }) => {
  api.on('GET /api/generate-brief', () => ({ delayMs: 1500, body: { error: 'slow' }, status: 500 }));
  await page.goto('/');
  await expect(page.getByText('Your coach is reading your recent sessions and notes…')).toBeVisible();
  await expect(session(page).locator('[aria-busy="true"]')).toBeVisible();
});

test('error: a failed build says so and offers Try again', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/generate-brief', { status: 500, body: { error: 'Claude is unavailable' } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Couldn't build today's plan" })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Claude is unavailable' })).toBeVisible();

  // Recover: the next try works
  api.off('GET /api/generate-brief');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(session(page).getByText('3 items')).toBeVisible();
});

test('network failure while building shows an error, not a blank tile', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the aborted request is logged' });
  api.on('GET /api/generate-brief', { abort: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Couldn't build today's plan" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('empty: a brand-new user with nothing logged still gets a working Today page', async ({ page, api }) => {
  api.log = [];
  api.goals = [];
  api.sessions = [];
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Streak' }).getByText('No sessions yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Nothing logged yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a goal to slot 1' })).toBeVisible();
});

test('already practised today: shows the recap instead of building a plan', async ({ page, api }) => {
  api.sessions = [
    { topic: 'Long tones', minutesPracticed: 10, selfRating: 4, practicedAt: todayKey() },
    { topic: 'Blues licks in F', minutesPracticed: 5, selfRating: 3, practicedAt: daysAgoKey(1) },
  ];
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Long tones')).toBeVisible();
  await expect(session(page).getByRole('button', { name: 'Start session' })).toHaveCount(0);
  expect(api.callsTo('GET /api/generate-brief')).toHaveLength(0);
});

test.describe('in the evening, west of UTC', () => {
  test.use({ timezoneId: 'America/Chicago' });

  test('the plan request carries your time zone, so the server plans for today and not tomorrow', async ({ page, api }) => {
    const cookies: (string | null)[] = [];
    const answer = sampleBrief(api.log);
    api.on('GET /api/generate-brief', async req => {
      cookies.push(await req.headerValue('cookie'));
      return { body: answer };
    });
    await page.goto('/');
    await expect(session(page).getByText('3 items')).toBeVisible();
    expect(cookies[0]).toContain('time-zone=America%2FChicago');
  });
});

test("the month's coach is used up: a plain plan, and when the coach is back", async ({ page, api }) => {
  const paused = "You've used this month's coach. It's back on January 1. Everything else still works.";
  api.on('GET /api/generate-brief', { body: { ...sampleBrief(api.log), coachPaused: paused } });
  await page.goto('/');
  await expect(session(page).getByText(paused)).toBeVisible();
  await expect(session(page).getByText('3 items')).toBeVisible();
});
