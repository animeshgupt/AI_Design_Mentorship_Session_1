// The `test` every spec uses. It gives each test:
// - `api`: the fake backend (see mockApi.ts), already answering the page's /api calls
// - a signed-in browser (the test account's session cookie), unless `signedIn` is false
// - a check after the test that the page logged no red console errors and made no /api call the
//   fake backend didn't know
//
// Env:
//   E2E_BASE_URL          the app to test (a Vercel preview in CI); unset = a local dev server
//   E2E_SUPABASE_URL, E2E_SUPABASE_KEY   the Supabase project that deployment uses, and its public
//                         (anon or publishable) key; unset = the fake one (fakeSupabase.mjs)
//   E2E_EMAIL, E2E_PASSWORD   a test account there (on the invite list with provider 'email')
//   VERCEL_AUTOMATION_BYPASS_SECRET  lets the tests through Vercel's deployment protection

import { test as base, expect, type Page } from '@playwright/test';
import { authClient } from '../../src/lib/session';
import { MockApi } from './mockApi';

export const ON_FAKE_SUPABASE = !process.env.E2E_BASE_URL;

/** Signs in with an email and password and returns the cookies the app would have set. */
export async function sessionCookies(email: string, password: string): Promise<{ name: string; value: string }[]> {
  const jar = new Map<string, string>();
  const { error } = await authClient(
    { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: list => list.forEach(c => jar.set(c.name, c.value)) },
    process.env.E2E_SUPABASE_URL ?? 'http://localhost:3101',
    process.env.E2E_SUPABASE_KEY ?? 'fake'
  ).auth.signInWithPassword({ email, password });
  if (error) throw new Error(`Signing in as the test account failed: ${error.message}`);
  return [...jar].filter(([, value]) => value).map(([name, value]) => ({ name, value }));
}

// One sign-in per worker, reused by its tests
let cookies: ReturnType<typeof sessionCookies> | null = null;
const testAccount = () => (cookies ??= sessionCookies(process.env.E2E_EMAIL ?? 'test@example.com', process.env.E2E_PASSWORD ?? 'e2e-password'));

type Fixtures = { api: MockApi; signedIn: boolean; consoleErrors: string[] };

// Known noise that isn't the app's fault: requests the fake backend cuts off on purpose
const IGNORED_CONSOLE = [/net::ERR_FAILED/, /net::ERR_INTERNET_DISCONNECTED/, /Failed to load resource/, /Download the React DevTools/];

export const test = base.extend<Fixtures>({
  signedIn: [true, { option: true }],
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', m => {
      if (m.type() === 'error' && !IGNORED_CONSOLE.some(r => r.test(m.text()))) errors.push(m.text());
    });
    page.on('pageerror', e => errors.push(`Uncaught: ${e.message}`));
    await use(errors);
  },
  // auto: every test gets the fake backend and the session cookie, even if it never names `api`
  api: [async ({ page, context, baseURL, signedIn, consoleErrors }, use, testInfo) => {
    const api = new MockApi();
    await api.install(page, baseURL!);
    if (signedIn) {
      await context.addCookies((await testAccount()).map(c => ({ ...c, url: baseURL! })));
    }
    await use(api);
    expect.soft(api.unknown, 'API calls the fake backend has no answer for').toEqual([]);
    if (!testInfo.annotations.some(a => a.type === 'console-errors-expected')) {
      expect.soft(consoleErrors, 'red errors in the browser console').toEqual([]);
    }
  }, { auto: true }],
});

/** Opens the account menu. Right after a page load the button may be on screen before it works. */
export async function openAccount(page: Page) {
  const menu = page.getByRole('dialog', { name: 'Account' });
  await expect(async () => {
    if (!(await menu.isVisible())) await page.getByRole('button', { name: 'Account' }).click();
    await expect(menu).toBeVisible({ timeout: 1_000 });
  }).toPass();
}

/** In a session: moves the clock on by two minutes, so Done logs the item instead of asking about it. */
export async function practiseTwoMinutes(page: Page) {
  const time = page.getByRole('progressbar', { name: 'Time on this item' });
  const justStarted = /^[0-9]$/; // under 10% of the item's minutes
  await expect(time).toHaveAttribute('aria-valuenow', justStarted);
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 2 * 60_000);
  await expect(time).not.toHaveAttribute('aria-valuenow', justStarted);
}

export { expect };
