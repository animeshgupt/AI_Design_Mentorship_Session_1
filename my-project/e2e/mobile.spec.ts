// FLOWS.md › 12. Phone and iPad. These run in the `ipad` and `phone` projects (and on desktop).
// Tagged @mobile so playwright.config.ts picks them for the touch devices.

import { test, expect, practiseTwoMinutes } from './support/test';

test('@mobile every top tab and button has a name a screen reader can say', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  const nav = page.getByRole('navigation', { name: 'Main' });
  for (const name of ['Today', 'Library', 'Quiz']) await expect(nav.getByRole('button', { name })).toBeVisible();
  // The Coach button: on a phone its word is hidden, so it needs a label of its own
  await expect(page.getByRole('button', { name: 'Coach', exact: true })).toBeVisible();
});

test('@mobile on a phone the tabs are at the bottom of every screen, clear of the content', async ({ page }) => {
  test.skip(page.viewportSize()!.width >= 640, 'iPad and laptop keep them in the top bar');
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(page.getByRole('banner').getByRole('button', { name: 'Library' })).toHaveCount(0);
  for (const name of ['Library', 'Quiz', 'Today']) {
    await nav.getByRole('button', { name }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(nav.getByRole('button', { name })).toHaveAttribute('aria-current', 'page');
    const box = (await nav.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(page.viewportSize()!.height);
  }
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
  await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeInViewport();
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

test('@mobile the whole rating fits on the log screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Exit session' }).click();
  await page.getByRole('button', { name: 'Log session' }).click();
  const rate = page.getByRole('group', { name: 'Rate Long tones' });
  await expect(rate.getByRole('button', { name: '5 of 5' })).toBeInViewport({ ratio: 1 });
  await rate.getByRole('button', { name: '5 of 5' }).click();
  // Nothing on the page needs a sideways scroll
  expect(await page.locator('[data-slot=table-container]').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});
