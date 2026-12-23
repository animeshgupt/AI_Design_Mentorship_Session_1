// FLOWS.md › 11. Getting around: the tabs, the URL, Back and Forward, keyboard and phone.

import { test, expect, openAccount } from './support/test';

const main = (page: import('@playwright/test').Page) => page.getByRole('navigation', { name: 'Main' });

test('the tabs change the screen and the URL, and Back returns', async ({ page }) => {
  await page.goto('/');
  await main(page).getByRole('button', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/view=tunes/);
  await main(page).getByRole('button', { name: 'Quiz' }).click();
  await expect(page.getByRole('heading', { name: 'Quiz', level: 1 })).toBeVisible();
  await expect(main(page).getByRole('button', { name: 'Quiz' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
});

test('a bookmarked screen opens on refresh', async ({ page }) => {
  await page.goto('/?view=foundations');
  await expect(page.getByRole('searchbox', { name: 'Search foundations' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('searchbox', { name: 'Search foundations' })).toBeVisible();
});

test('an unknown screen in the URL falls back to Today', async ({ page }) => {
  await page.goto('/?view=nope');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
});

test('a page that does not exist shows a not-found page', async ({ page }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 404 is logged by the browser' });
  const res = await page.goto('/no-such-page');
  expect(res?.status()).toBe(404);
});

test('keyboard only: Tab reaches the tabs and Enter switches screens', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  // Tab until the Library tab has focus (it's in the top bar, so it comes early)
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Tab');
    if (await main(page).getByRole('button', { name: 'Library' }).evaluate(el => el === document.activeElement)) break;
  }
  await expect(main(page).getByRole('button', { name: 'Library' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
});

test('dark mode, from the account menu', async ({ page }) => {
  await page.goto('/');
  await openAccount(page);
  const html = page.locator('html');
  const dark = page.getByRole('switch', { name: 'Dark mode' });
  await expect(dark).not.toBeChecked();
  await dark.click();
  await expect(html).toHaveClass(/dark/);
  await page.reload();
  await expect(html).toHaveClass(/dark/); // remembered
});

test('practice days, from the account menu, change the week on Today and stay', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('/6 days')).toBeVisible();
  await openAccount(page);
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0); // nothing to save
  await page.getByLabel('Practice days a week').selectOption('4');
  await expect(page.getByText('/4 days')).toBeVisible();
  await page.reload();
  await expect(page.getByText('/4 days')).toBeVisible();
});
