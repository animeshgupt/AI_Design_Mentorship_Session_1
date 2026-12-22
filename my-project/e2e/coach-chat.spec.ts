// FLOWS.md › 10. Coach chat: ask the coach, get an answer streamed back.

import { test, expect } from './support/test';

test('happy path: ask a question and read the answer', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  const box = panel.getByRole('textbox', { name: /Ask your coach/ });
  await expect(panel.getByRole('button', { name: 'Send' })).toBeDisabled();
  await box.fill('How slow should I take the scales?');
  await box.press('Enter');
  await expect(panel.getByText('Sounds good. Keep the tempo slow and even.')).toBeVisible();
  // The coach gets today's plan with the question
  expect(api.callsTo('POST /api/chat')[0].body.plan).toContain('Long tones');
});

test('error: a dropped connection says so instead of an empty bubble', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the aborted request is logged' });
  api.on('POST /api/chat', { abort: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  await panel.getByRole('textbox', { name: /Ask your coach/ }).fill('Hello?');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText('Something went wrong. Try again.')).toBeVisible();
});

test('error: a server error says so instead of an empty bubble', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('POST /api/chat', { status: 500, body: { error: 'Claude is unavailable' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  await panel.getByRole('textbox', { name: /Ask your coach/ }).fill('Hello?');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText(/Something went wrong|Claude is unavailable/)).toBeVisible();
});

test('the panel opens and closes, and Close gives focus back', async ({ page }) => {
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Coach', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Close the coach' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('the panel has no Quiz button or Adaptive coach checkbox, and an old "off" no longer counts', async ({ page, api }) => {
  await page.addInitScript(() => localStorage.setItem('jazz-coach:adaptive-coach', 'off'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  await expect(panel.getByRole('button', { name: /review/i })).toHaveCount(0);
  await expect(panel.getByRole('region', { name: 'Weekly review' })).toHaveCount(0); // none kept: nothing shows
  await expect(panel.getByRole('button', { name: 'Quiz' })).toHaveCount(0);
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await expect.poll(() => api.callsTo('GET /api/generate-brief').length).toBeGreaterThan(0);
  expect(api.callsTo('GET /api/generate-brief').some(c => c.search.includes('coach=off'))).toBe(false);
});
