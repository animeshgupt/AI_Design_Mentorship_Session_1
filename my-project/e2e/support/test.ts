// The `test` every spec uses. It gives each test:
// - `api`: the fake backend (see mockApi.ts), already answering the page's /api calls
// - a signed-in browser (the app_auth cookie), unless the test is in a `loggedOut` describe
// - a check after the test that the page logged no red console errors and made no /api call the
//   fake backend didn't know
//
// Env:
//   E2E_BASE_URL          the app to test (a Vercel preview in CI); unset = a local dev server
//   E2E_APP_PASSWORD      the app's APP_PASSWORD on that deployment
//   VERCEL_AUTOMATION_BYPASS_SECRET  lets the tests through Vercel's deployment protection

import { test as base, expect } from '@playwright/test';
import { MockApi } from './mockApi';

export const APP_PASSWORD = process.env.E2E_APP_PASSWORD ?? 'e2e-password';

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
  // auto: every test gets the fake backend and the sign-in cookie, even if it never names `api`
  api: [async ({ page, context, baseURL, signedIn, consoleErrors }, use, testInfo) => {
    const api = new MockApi();
    await api.install(page, baseURL!);
    if (signedIn) {
      // Sign in through the real /api/login, so the cookie is whatever the server issues
      const res = await context.request.post('/api/login', { data: { password: APP_PASSWORD } });
      expect(res.ok(), `signing in with E2E_APP_PASSWORD failed (${res.status()})`).toBe(true);
    }
    await use(api);
    expect.soft(api.unknown, 'API calls the fake backend has no answer for').toEqual([]);
    if (!testInfo.annotations.some(a => a.type === 'console-errors-expected')) {
      expect.soft(consoleErrors, 'red errors in the browser console').toEqual([]);
    }
  }, { auto: true }],
});

export { expect };
