// FLOWS.md › 5. Teacher's work: type what your teacher assigned, check what the coach understood,
// save it.

import { test, expect } from './support/test';

const tile = (page: import('@playwright/test').Page) => page.getByRole('region', { name: "Teacher's work" });

test('happy path: type it, check the breakdown, save it', async ({ page, api }) => {
  await page.goto('/');
  await tile(page).getByRole('button', { name: 'Add' }).click();
  const box = tile(page).getByRole('textbox', { name: 'What did your teacher assign?' });
  await expect(box).toBeVisible();
  // Empty form: nothing to read yet
  await expect(tile(page).getByRole('button', { name: 'Read it' })).toBeDisabled();
  await box.fill('1 3 b5 6 b7 in all keys');
  await tile(page).getByRole('button', { name: 'Read it' }).click();
  await expect(tile(page).getByText('Play 1, 3, flat 5, 6 and flat 7')).toBeVisible();

  await tile(page).getByRole('button', { name: /^Save/ }).click();
  await expect(tile(page).getByRole('heading', { name: '1 3 b5 6 b7' })).toBeVisible();
  expect(api.assignments).toHaveLength(1);
});

test('error: when the coach can\'t read it, it says so and keeps your text', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('POST /api/assignments', { status: 500, body: { error: "The coach couldn't make sense of that. Try saying it another way." } });
  await page.goto('/');
  await tile(page).getByRole('button', { name: 'Add' }).click();
  await tile(page).getByRole('textbox').fill('asdf');
  await tile(page).getByRole('button', { name: 'Read it' }).click();
  await expect(tile(page).getByText("The coach couldn't make sense of that.")).toBeVisible();
  await expect(tile(page).getByRole('textbox')).toHaveValue('asdf');
});

test('cancel closes the form without saving', async ({ page, api }) => {
  await page.goto('/');
  await tile(page).getByRole('button', { name: 'Add' }).click();
  await tile(page).getByRole('textbox').fill('something');
  await tile(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(tile(page).getByRole('textbox')).toHaveCount(0);
  expect(api.callsTo('POST /api/assignments')).toHaveLength(0);
});
