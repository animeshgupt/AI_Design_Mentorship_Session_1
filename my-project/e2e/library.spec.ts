// FLOWS.md › 8. Tunes and 9. Foundations (Library): browse, search, open.

import { sampleTunes } from './support/fixtures';
import { test, expect } from './support/test';

test('tunes: search, open a tune, close it with Back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' }).click();
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: 'Tunes' }).click();
  await page.getByRole('searchbox', { name: 'Search tunes' }).fill('airegin');
  const list = page.getByRole('main').getByRole('list').first();
  await expect(list.getByRole('button')).toHaveCount(1);
  await list.getByRole('button', { name: /^Airegin/ }).click();
  await expect(page).toHaveURL(/tune=/);
  await expect(page.getByRole('main').getByRole('button', { name: 'Set as goal' }).first()).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/tune=/);
});

test('tunes: a search with no match says so', async ({ page }) => {
  await page.goto('/?view=tunes');
  await page.getByRole('searchbox', { name: 'Search tunes' }).fill('zzzz no such tune');
  await expect(page.getByText('No tunes match.')).toBeVisible();
});

test('tunes: when the server list fails, the built-in catalog still shows', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/tunes', { status: 500, body: { error: 'disk' } });
  await page.goto('/?view=tunes');
  await expect(page.getByRole('button', { name: /^Autumn Leaves/ })).toBeVisible();
});

test('tunes: a link to a tune opens it directly', async ({ page }) => {
  await page.goto('/?view=tunes&tune=airegin');
  await expect(page.getByText('36-bar form').first()).toBeVisible();
});

// iPad landscape width: the narrowest screen with the detail beside the grid
test('tunes: the open tune stays in view while the grid scrolls', async ({ page, api }) => {
  api.on('GET /api/tunes', { body: { tunes: sampleTunes(60) } }); // enough rows to scroll
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto('/?view=tunes&tune=airegin');
  const detail = page.getByRole('complementary', { name: 'Tune details' });
  await expect(detail).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(detail.getByText('36-bar form')).toBeInViewport({ ratio: 1 });
  await expect(detail.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  // The whole card fits on the screen, clear of the top bar, and its last section can be reached
  const card = (await detail.boundingBox())!;
  const bar = (await page.locator('header').first().boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(card.y + card.height).toBeLessThanOrEqual(834);
  await detail.getByRole('link').last().scrollIntoViewIfNeeded();
  await expect(detail.getByRole('link').last()).toBeInViewport();
});

test('foundations: browse a concept and search', async ({ page }) => {
  await page.goto('/?view=foundations');
  await page.getByRole('button', { name: 'Dorian (core)' }).click();
  await expect(page.getByRole('heading', { name: 'Formula' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search foundations' }).fill('zzzz');
  await expect(page.getByText('Nothing matches.')).toBeVisible();
});
