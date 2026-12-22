// FLOWS.md › 1. Sign in. Uses the real sign-in routes and the real middleware. Choosing a Google
// account needs the fake Supabase (a local run); on a deployment those tests are skipped, because
// a test can't sign in to Google. Nothing here writes data.

import { test, expect, ON_FAKE_SUPABASE, sessionCookies } from './support/test';

const google = (page: import('@playwright/test').Page) => page.getByRole('link', { name: 'Sign in with Google' });

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('opening the app sends you to sign in', async ({ page }) => {
    await page.goto('/?view=tunes');
    await expect(page).toHaveURL(/\/login\?next=/);
    await expect(google(page)).toHaveAttribute('href', `/auth/google?next=${encodeURIComponent('/?view=tunes')}`);
  });

  test('keyboard only: Tab reaches the button', async ({ page }) => {
    await page.goto('/login');
    await page.keyboard.press('Tab');
    await expect(google(page)).toBeFocused();
  });

  test('a made-up session cookie counts as signed out', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'blue-bridge-session', value: 'made-up', url: baseURL! }]);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
  });

  test('the failed copy of a doubled Google reply: you still get in, without an error', async ({ page, context, baseURL }) => {
    await page.goto('/login?error=failed&next=%2F%3Fview%3Dtunes');
    await expect(page.getByRole('status')).toHaveText('Signing in…');
    // The copy that worked sets the session a moment later
    await context.addCookies((await sessionCookies(process.env.E2E_EMAIL ?? 'test@example.com', process.env.E2E_PASSWORD ?? 'e2e-password')).map(c => ({ ...c, url: baseURL! })));
    await expect(page).toHaveURL(/\/\?view=tunes/);
  });

  test('a sign-in that really failed says so', async ({ page }) => {
    await page.goto('/login?error=failed');
    await expect(page.getByText("Couldn't sign you in. Try again.")).toBeVisible();
    await expect(google(page)).toBeVisible();
  });

  test("Google's button shows Google's own, current logo", async ({ page }) => {
    test.skip(ON_FAKE_SUPABASE, 'loads the logo from Google, so it needs the network');
    await page.route('https://www.gstatic.com/images/branding/**', r => r.continue());
    await page.goto('/login');
    await expect.poll(() => google(page).locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  });

  test("a session signed by someone else's key counts as signed out", async ({ page, context, baseURL }) => {
    const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = `${b64({ alg: 'ES256', typ: 'JWT', kid: 'fake' })}.${b64({ sub: '00000000-0000-4000-8000-00000000000a', role: 'authenticated', exp })}.${Buffer.alloc(64, 1).toString('base64url')}`;
    const value = `base64-${b64({ access_token: token, refresh_token: 'x', expires_at: exp, expires_in: 3600, token_type: 'bearer', user: { id: 'x' } })}`;
    await context.addCookies([{ name: 'blue-bridge-session', value, url: baseURL! }]);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
  });

  for (const next of ['https://example.com/phish', '//example.com/phish']) {
    test(`a ?next= that points off the site (${next}) is dropped`, async ({ page }) => {
      await page.goto(`/login?next=${encodeURIComponent(next)}`);
      await expect(google(page)).toHaveAttribute('href', '/auth/google');
    });
  }

  test.describe('choosing a Google account', () => {
    test.skip(!ON_FAKE_SUPABASE, 'needs the fake Google');

    test('someone invited lands on the page they were going to', async ({ page }) => {
      await page.goto('/?view=tunes');
      await google(page).click();
      await page.getByRole('link', { name: 'test@example.com' }).click();
      await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
      expect(new URL(page.url()).search).toBe('?view=tunes');
    });

    test('someone not invited is told so and gets nothing', async ({ page }) => {
      await page.goto('/login');
      await google(page).click();
      await page.getByRole('link', { name: 'stranger@example.com' }).click();
      await expect(page.getByText("isn't on the invite list")).toBeVisible();
      await page.goto('/');
      await expect(page).toHaveURL(/\/login/);
    });

    test('Cancel at Google comes back to sign in, still knowing where you were going', async ({ page }) => {
      await page.goto('/?view=tunes');
      await google(page).click();
      await page.getByRole('link', { name: 'Cancel' }).click();
      await expect(page.getByText('Sign-in was cancelled.')).toBeVisible();
      await expect(google(page)).toHaveAttribute('href', /next=/);
    });

    test('a session about to run out is renewed, for the page and for the browser', async ({ page, context, baseURL }) => {
      const old = await sessionCookies('test@example.com', 'e2e-expiring');
      await context.addCookies(old.map(c => ({ ...c, url: baseURL! })));
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
      const now = (await context.cookies()).filter(c => c.name.startsWith('blue-bridge-session'));
      expect(now.map(c => c.value).join('')).not.toBe(old.map(c => c.value).join(''));
      expect(now.every(c => c.httpOnly)).toBe(true);
      expect((await context.request.get('/api/goals')).status()).toBe(200);
    });

    test("two people on one device never see each other's plan, and get only their own data", async ({ page, api }) => {
      const signInAs = async (email: string) => {
        await page.goto('/login');
        await google(page).click();
        await page.getByRole('link', { name: email }).click();
        await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
      };
      const plans = () => api.calls.filter(c => c.path === '/api/generate-brief').length;
      // The real server, not the fake backend: what does this session get?
      const goals = async () => JSON.stringify(await (await page.context().request.get('/api/goals')).json());

      await signInAs('test@example.com');
      await expect.poll(plans).toBe(1);
      expect(await goals()).toContain('autumn-leaves');
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.includes('jazz-coach:brief:')))).toBe(true);

      await page.getByRole('button', { name: 'Account' }).click();
      await expect(page.getByRole('heading', { name: 'Test Player' })).toBeVisible();
      await page.getByRole('button', { name: 'Sign out' }).click();
      await expect(page).toHaveURL(/\/login/);
      await page.goto('/');
      await expect(page).toHaveURL(/\/login/);

      await signInAs('friend@example.com');
      await expect.poll(plans).toBe(2); // not the plan saved for the first person
      expect(await goals()).not.toContain('autumn-leaves');
    });
  });
});

test("the owner's saved plan from before accounts carries over", async ({ page }) => {
  test.skip(!ON_FAKE_SUPABASE, 'the test account on a deployment is not the owner');
  await page.addInitScript(() => localStorage.setItem('practice-days-per-week', '5'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible();
  // The heading comes with the page; the move happens a moment later, when the app starts in the browser
  const storedKeys = () => page.evaluate(() => Object.keys(localStorage));
  await expect.poll(storedKeys).toContain('person:00000000-0000-4000-8000-00000000000a:practice-days-per-week');
  const keys = await storedKeys();
  expect(keys).not.toContain('practice-days-per-week');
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
    ['GET', '/api/files/SheetMusic/someone/photo.png'],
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
