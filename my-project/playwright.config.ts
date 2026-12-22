import { defineConfig, devices } from '@playwright/test';

// End-to-end tests: Playwright opens a real browser and clicks through the app like you would.
// The flows they cover are listed in FLOWS.md.
//
//   npm run e2e                      starts a local dev server and tests it
//   E2E_BASE_URL=https://… npm run e2e   tests a deployed app (CI does this with the Vercel preview)

const baseURL = process.env.E2E_BASE_URL || 'http://localhost:3100';
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  timeout: 30_000,
  expect: { timeout: 7_000 },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    // Vercel deployment protection: the header lets the browser in, the cookie keeps it in
    extraHTTPHeaders: bypass ? { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'samesitenone' } : undefined,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // iPad is the target device; the mobile project runs the specs tagged @mobile
    { name: 'ipad', use: { ...devices['iPad Pro 11'], browserName: 'chromium' }, grep: /@mobile/ },
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium' }, grep: /@mobile/ },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : [
        { command: 'node e2e/support/fakeSupabase.mjs', url: 'http://localhost:3101/auth/v1/.well-known/jwks.json', reuseExistingServer: !process.env.CI },
        {
          command: 'npx next dev -p 3100',
          url: 'http://localhost:3100/login',
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          // These win over .env.local, so a local run never signs in to your real Supabase
          env: {
            NEXT_PUBLIC_SUPABASE_URL: 'http://localhost:3101',
            NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fake',
            SUPABASE_SERVICE_ROLE_KEY: 'fake',
            NEXT_TELEMETRY_DISABLED: '1',
          },
        },
      ],
});
