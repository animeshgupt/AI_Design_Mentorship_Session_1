// Flow 4: the goals strip on Today (FLOWS.md)
import { test, expect } from './support/test';
import { sampleGoal } from './support/fixtures';

const strip = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Goals' });

test('active and Up next goals are chips, and a chip opens its goal @mobile', async ({ page, api }) => {
  api.goals = [sampleGoal({ nextStep: 'Next: D and A' }), sampleGoal({ id: 'goal-2', label: 'Blues heads', status: 'next' })];
  await page.goto('/');
  await expect(strip(page).getByRole('button', { name: 'Blues heads, up next. Edit goal' })).toBeVisible();
  await strip(page).getByRole('button', { name: /^Major scales in all 12 keys.*Edit goal$/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit goal: Major scales in all 12 keys' });
  await expect(sheet.getByText('Next: D and A')).toBeVisible();
});

test('the menu practises a goal now, and marks it done', async ({ page, api }) => {
  await page.goto('/');
  const options = strip(page).getByRole('button', { name: 'Options for Major scales in all 12 keys' });
  await options.click();
  await page.getByRole('menuitem', { name: 'Practise now' }).click();
  await expect.poll(() => api.callsTo('GET /api/generate-brief').some(c => c.search.includes('goal=goal-1'))).toBe(true);
  await options.click();
  await page.getByRole('menuitem', { name: 'Mark done' }).click();
  await expect.poll(() => api.callsTo('PATCH /api/goals').map(c => c.body)).toContainEqual({ id: 'goal-1', action: 'done' });
});

test('+ adds a goal while a slot is free, and goes away when three are active', async ({ page, api }) => {
  await page.goto('/');
  await strip(page).getByRole('button', { name: 'Add a goal to slot 2' }).click();
  await expect(page.getByRole('dialog', { name: 'Add a goal' })).toBeVisible();
  api.goals = [1, 2, 3].map(n => sampleGoal({ id: `goal-${n}`, label: `Goal ${n}`, position: n }));
  await page.reload();
  await expect(strip(page).getByRole('button', { name: 'Options for Goal 3' })).toBeVisible();
  await expect(strip(page).getByRole('button', { name: /^Add a goal/ })).toHaveCount(0);
});

test('finished goals open from Done', async ({ page, api }) => {
  api.goals = [sampleGoal(), sampleGoal({ id: 'goal-2', label: 'Blues heads', status: 'done', finishedAt: new Date().toISOString() })];
  await page.goto('/');
  await strip(page).getByRole('button', { name: 'Done (1)' }).click();
  await expect(page.getByRole('dialog', { name: 'All goals' }).getByText('Blues heads')).toBeVisible();
});

test('All goals shows every name in full @mobile', async ({ page, api }) => {
  const names = ['All the Things You Are', 'Blues heads', 'Major scales in all 12 keys, straight and in thirds'];
  api.goals = [
    sampleGoal(),
    sampleGoal({ id: 'goal-2', label: names[0], status: 'next', targetDate: '2027-01-20' }),
    sampleGoal({ id: 'goal-3', label: names[1], status: 'done', finishedAt: new Date().toISOString() }),
    sampleGoal({ id: 'goal-4', label: names[2], status: 'done', finishedAt: '2026-01-11T12:00:00Z' }),
  ];
  await page.goto('/');
  await strip(page).getByRole('button', { name: 'Done (2)' }).click();
  for (const name of names) {
    const text = page.getByRole('dialog', { name: 'All goals' }).getByText(name, { exact: true });
    await expect(text).toBeVisible();
    // Cut-off text is wider than its box
    expect(await text.evaluate(el => el.scrollWidth - el.clientWidth), name).toBeLessThanOrEqual(0);
  }
});

test('one goal does not stretch across the strip @mobile', async ({ page }) => {
  await page.goto('/');
  const chip = strip(page).getByRole('listitem').filter({ hasText: 'Major scales in all 12 keys' });
  await expect(chip).toBeVisible();
  expect((await chip.boundingBox())!.width).toBeLessThanOrEqual(320);
});
