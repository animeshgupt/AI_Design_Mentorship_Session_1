// FLOWS.md › 7. Practice items (Library): see, edit and delete what sessions are built from.
// Adding is done through the Coach chat (adding-practice.spec.ts).

import { test, expect } from './support/test';

test('there is no Add button here: adding goes through the Coach chat', async ({ page }) => {
  await page.goto('/?view=items');
  await expect(page.getByRole('row', { name: /Long tones/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add item' })).toHaveCount(0);
});

test('bad input: clearing the name shows an error and saves nothing', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 400 is logged by the browser' });
  await page.goto('/?view=items');
  await page.getByRole('button', { name: 'Edit Long tones' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit: Long tones' });
  await dialog.getByLabel('Topic').fill('');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Give the item a name');
  expect(api.log.find(e => e.id === 'item-long-tones')?.topic).toBe('Long tones');
});

test('edit an item', async ({ page, api }) => {
  await page.goto('/?view=items');
  await page.getByRole('button', { name: 'Edit Long tones' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit: Long tones' });
  await dialog.getByLabel('Notes').fill('Hold each note 8 beats');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  expect(api.callsTo('PATCH /api/inventory')[0].body).toMatchObject({ id: 'item-long-tones', notes: 'Hold each note 8 beats' });
});

test('delete asks first, then removes the item', async ({ page }) => {
  await page.goto('/?view=items');
  await page.getByRole('button', { name: 'Delete Blues licks in F' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Blues licks in F?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('row', { name: /Blues licks in F/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete Blues licks in F' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('row', { name: /Blues licks in F/ })).toHaveCount(0);
});

test('empty: no items yet explains where they come from', async ({ page, api }) => {
  api.log = [];
  await page.goto('/?view=items');
  await expect(page.getByRole('heading', { name: 'No practice items yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Pick a tune' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search tunes' })).toBeVisible();
});

test('error: the list says why it could not load', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/inventory', { status: 500, body: { error: 'Notion is not responding' } });
  await page.goto('/?view=items');
  await expect(page.getByText('Notion is not responding')).toBeVisible();
});

test('keyboard only: the edit dialog opens, takes focus, and closes with Escape', async ({ page }) => {
  await page.goto('/?view=items');
  await page.getByRole('button', { name: 'Edit Long tones' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog').getByLabel('Topic')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});
