// FLOWS.md › 12. Phone and iPad. These run in the `ipad` and `phone` projects (and on desktop).
// Tagged @mobile so playwright.config.ts picks them for the touch devices.

import { test, expect } from './support/test';

test('@mobile every top tab and button has a name a screen reader can say', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Today', 'Library', 'Quiz']) await expect(nav.getByRole('button', { name })).toBeVisible();
  // The Coach button: on a phone its word is hidden, so it needs a label of its own
  await expect(page.getByRole('button', { name: 'Coach', exact: true })).toBeVisible();
});

test('@mobile nothing on Today is wider than the screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('@mobile start a session and reach the first item', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { name: 'Long tones', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Done — Next' })).toBeInViewport();
});

test('@mobile the main buttons are big enough to tap (44 px)', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch sizes only apply on touch screens');
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).waitFor();
  for (const b of [page.getByRole('button', { name: 'Start session' }), page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' })]) {
    const box = await b.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
