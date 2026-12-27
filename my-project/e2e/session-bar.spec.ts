// FLOWS.md › 2. Today's plan, on a phone: the session is a bar at the bottom of Today, and its
// details open in a sheet. Runs in the `phone` project; on iPad only the last test does.

import { test, expect, practiseTwoMinutes } from './support/test';
import { todayKey } from './support/fixtures';

type Page = import('@playwright/test').Page;
const bar = (page: Page) => page.getByRole('region', { name: 'Session bar' });
const details = (page: Page) => bar(page).getByRole('button', { name: /Show details$/ });
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Session' });

test.describe('phone', () => {
  test.beforeEach(({ page }) => test.skip(page.viewportSize()!.width >= 640, 'the bar is for phones'));

  test('@mobile the bar stays in view while scrolling, and Start opens the first item', async ({ page }) => {
    await page.goto('/');
    const start = bar(page).getByRole('button', { name: 'Start session' });
    await expect(bar(page).getByText('20 min')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Session', exact: true })).toHaveCount(0); // no tile as well
    // The last tile scrolls clear of the bar
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(start).toBeInViewport({ ratio: 1 });
    const quiz = await page.getByRole('region', { name: 'Quiz' }).boundingBox();
    expect(quiz!.y + quiz!.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y);
    await start.click();
    await expect(page.getByRole('heading', { name: 'Long tones', level: 2 })).toBeVisible();
  });

  test('@mobile the summary opens the plan, and changes there show on the bar', async ({ page }) => {
    await page.goto('/');
    await details(page).click();
    await expect(sheet(page).getByRole('heading', { name: 'Blues licks in F' })).toBeVisible();
    await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await sheet(page).getByRole('button', { name: 'Increase minutes for Long tones' }).click();
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(bar(page).getByText('21 min')).toBeVisible();
    // Start works from the sheet too
    await details(page).click();
    await sheet(page).getByRole('button', { name: 'Start session' }).click();
    await expect(page.getByRole('heading', { name: 'Long tones', level: 2 })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
  });

  test('@mobile planning, then an error you can retry from the bar', async ({ page, api }) => {
    test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
    api.on('GET /api/generate-brief', () => ({ delayMs: 1000, status: 500, body: { error: 'Claude is unavailable' } }));
    await page.goto('/');
    await expect(bar(page).getByText('Planning…')).toBeVisible();
    await expect(bar(page).getByText("Couldn't build today's plan")).toBeVisible();
    api.off('GET /api/generate-brief');
    await bar(page).getByRole('button', { name: 'Try again' }).click();
    await expect(bar(page).getByRole('button', { name: 'Start session' })).toBeVisible();
  });

  test('@mobile a half-done session resumes from the bar', async ({ page }) => {
    await page.goto('/');
    await bar(page).getByRole('button', { name: 'Start session' }).click();
    await practiseTwoMinutes(page);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByText('Item 2 of 3')).toBeVisible();
    await page.reload();
    await expect(bar(page).getByText('Item 2 of 3')).toBeVisible();
    await bar(page).getByRole('button', { name: 'Resume session' }).click();
    await expect(page.getByRole('heading', { name: 'Major scales – all 12 keys', level: 2 })).toBeVisible();
  });

  test('@mobile already practised today: the bar says so, and the sheet has the recap', async ({ page, api }) => {
    api.sessions = [{ topic: 'Long tones', minutesPracticed: 10, selfRating: 4, practicedAt: todayKey() }];
    await page.goto('/');
    await expect(bar(page).getByText('Nice work today')).toBeVisible();
    await expect(bar(page).getByRole('button', { name: 'Start session' })).toHaveCount(0);
    await details(page).click();
    await expect(sheet(page).getByRole('button', { name: 'Start a new session' })).toBeVisible();
  });

  test('@mobile Practise now on a goal asks before replacing an edited plan', async ({ page }) => {
    await page.goto('/');
    await details(page).click();
    await sheet(page).getByRole('button', { name: 'Edit', exact: true }).click();
    await sheet(page).getByRole('button', { name: 'Increase minutes for Long tones' }).click();
    await sheet(page).getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Options for Major scales in all 12 keys' }).click();
    await page.getByRole('menuitem', { name: 'Practise now' }).click();
    await expect(sheet(page).getByRole('button', { name: 'Replace plan' })).toBeVisible();
  });
});

test('@mobile iPad and laptop keep the tile, with no bar', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 640, 'phones have the bar');
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Session', exact: true })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});
