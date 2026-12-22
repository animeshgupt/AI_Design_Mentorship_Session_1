// FLOWS.md › 1. Sign in. Uses the real /api/login and the real middleware (no fakes), so it
// checks the password gate on whatever deployment the tests point at. Nothing here writes data.

import { test, expect, APP_PASSWORD } from './support/test';

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('opening the app sends you to sign in, then back to where you were going', async ({ page, api }) => {
    await page.goto('/?view=tunes');
    await expect(page).toHaveURL(/\/login\?next=/);
    await page.getByPlaceholder('Password').fill(APP_PASSWORD);
    await page.getByRole('button', { name: 'Enter' }).click();
    await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(api.calls.length).toBeGreaterThan(0);
  });

  test('wrong password shows an error and keeps you on the sign-in page', async ({ page }) => {
    await page.goto('/login');
    await page.getByPlaceholder('Password').fill('not-the-password');
    await page.getByRole('button', { name: 'Enter' }).click();
    await expect(page.getByText('Incorrect password')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
    // The button comes back so you can try again
    await expect(page.getByRole('button', { name: 'Enter' })).toBeEnabled();
  });

  test('empty form: Enter stays disabled until you type', async ({ page }) => {
    await page.goto('/login');
    const enter = page.getByRole('button', { name: 'Enter' });
    await expect(enter).toBeDisabled();
    await page.getByPlaceholder('Password').fill('x');
    await expect(enter).toBeEnabled();
    await page.getByPlaceholder('Password').fill('');
    await expect(enter).toBeDisabled();
  });

  test('keyboard only: the field has focus and Enter submits', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByPlaceholder('Password')).toBeFocused();
    await page.keyboard.type(APP_PASSWORD);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  });

  test('an old or wrong sign-in cookie counts as signed out', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'app_auth', value: 'an-old-password', url: baseURL! }]);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
  });

  for (const next of ['https://example.com/phish', '//example.com/phish']) {
    test(`a ?next= that points off the site (${next}) is not followed`, async ({ page }) => {
      // Stand in for the other site, so following the link would visibly land there
      await page.route('https://example.com/**', r => r.fulfill({ contentType: 'text/html', body: '<h1>Not Blue Bridge</h1>' }));
      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      await page.getByPlaceholder('Password').fill(APP_PASSWORD);
      await page.getByRole('button', { name: 'Enter' }).click();
      await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
      expect(new URL(page.url()).hostname).not.toBe('example.com');
    });
  }
});

// Data and permissions: without the cookie, no API hands out data or accepts writes
test.describe('API without signing in', () => {
  const routes = [
    ['GET', '/api/inventory'],
    ['GET', '/api/goals'],
    ['GET', '/api/session-log'],
    ['GET', '/api/quiz'],
    ['GET', '/api/assignments'],
    ['GET', '/api/tunes'],
    ['POST', '/api/session-log'],
    ['POST', '/api/inventory'],
    ['POST', '/api/chat'],
    ['DELETE', '/api/goals'],
  ] as const;
  for (const [method, path] of routes) {
    test(`${method} ${path} answers 401`, async ({ playwright, baseURL }) => {
      const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
      const ctx = await playwright.request.newContext({ baseURL, extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass } : {} });
      const res = await ctx.fetch(path, { method, data: method === 'GET' ? undefined : {} });
      expect(res.status()).toBe(401);
      await ctx.dispose();
    });
  }
});
