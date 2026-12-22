// FLOWS.md › 5. Adding practice: everything is added through the Coach chat. You say what you're
// working on, the coach shows a breakdown card, you say whose practice it is and save it.
// Teacher's work becomes an assignment (listed under Library › Practice items, not on Today); your own becomes a practice item.

import { test, expect } from './support/test';
import { sampleDraft } from './support/fixtures';
import type { Page } from '@playwright/test';

const coach = (page: Page) => page.getByRole('complementary', { name: 'Music Coach' });

async function ask(page: Page, text: string) {
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const box = coach(page).getByRole('textbox', { name: /Ask your coach/ });
  await box.fill(text);
  await box.press('Enter');
}

/** Another message, with the coach already open. */
async function ask2(page: Page, text: string) {
  const box = coach(page).getByRole('textbox', { name: /Ask your coach/ });
  await box.fill(text);
  await box.press('Enter');
}

test.beforeEach(async ({ api }) => {
  // The coach answers with a breakdown card, then a line of text
  api.on('POST /api/chat', (_req, body) => {
    const said = body.messages.at(-1).content as string;
    return { stream: [{ type: 'assignment', draft: sampleDraft(said) }, { type: 'text', text: 'Check the keys, then save it.' }] };
  });
});

test("happy path, teacher's work: the breakdown is saved as an assignment in the Library", async ({ page, api }) => {
  await page.goto('/');
  await ask(page, 'My teacher assigned 1 3 b5 6 b7 in all keys');
  const card = coach(page);
  await expect(card.getByRole('heading', { name: '1 3 b5 6 b7' })).toBeVisible();
  // It mentions the teacher, so the card starts on "From my teacher"
  await expect(card.getByRole('button', { name: 'From my teacher' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(card.getByText(/Saved: 1 3 b5 6 b7/)).toBeVisible();
  expect(api.callsTo('POST /api/assignments')[0].body.draft.title).toBe('1 3 b5 6 b7');
  expect(api.callsTo('POST /api/inventory')).toHaveLength(0);

  // Not on Today; listed in Library › Practice items
  await page.getByRole('button', { name: 'Close the coach' }).click();
  await expect(page.getByRole('region', { name: "Teacher's work" })).toHaveCount(0);
  await page.goto('/?view=items');
  await expect(page.getByRole('region', { name: "Teacher's work" }).getByRole('heading', { name: '1 3 b5 6 b7' })).toBeVisible();
});

test('happy path, own practice: saved as a practice item, then asks about a goal', async ({ page, api }) => {
  await page.goto('/');
  await ask(page, 'I want to practise 1 3 b5 6 b7 in all keys');
  const card = coach(page);
  await expect(card.getByRole('button', { name: 'My own practice' })).toHaveAttribute('aria-pressed', 'true');
  await card.getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(card.getByText(/Make it a goal too\?/)).toBeVisible();
  const [saved] = api.callsTo('POST /api/inventory');
  expect(saved.body).toMatchObject({ topic: '1 3 b5 6 b7', source: 'Me' });
  expect(saved.body.breakdown).toBeTruthy();
  expect(api.log.map(e => e.topic)).toContain('1 3 b5 6 b7');

  await card.getByRole('button', { name: 'Just a practice item' }).click();
  await expect(card.getByText('Kept as a practice item.')).toBeVisible();
});

test('you can switch whose practice it is before saving', async ({ page, api }) => {
  await page.goto('/');
  await ask(page, 'I want to practise 1 3 b5 6 b7 in all keys');
  const card = coach(page);
  await card.getByRole('button', { name: 'From my teacher' }).click();
  await card.getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(card.getByText(/Saved:/)).toBeVisible();
  expect(api.callsTo('POST /api/assignments')).toHaveLength(1);
});

test('error: a failed save says so, and the card stays so you can try again', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('POST /api/assignments', { status: 500, body: { error: 'Supabase is down' } });
  await page.goto('/');
  await ask(page, 'My teacher assigned 1 3 b5 6 b7 in all keys');
  const card = coach(page);
  await card.getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(card.getByText('Supabase is down')).toBeVisible();
  api.off('POST /api/assignments');
  await card.getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(card.getByText(/Saved:/)).toBeVisible();
});

test("teacher's work in the Library: mark it done, or remove it after a second tap", async ({ page, api }) => {
  api.assignments = [{ ...sampleDraft(), id: 'a1', createdAt: new Date().toISOString(), status: 'active', today: null }];
  await page.goto('/?view=items');
  const tile = page.getByRole('region', { name: "Teacher's work" });
  await tile.getByRole('button', { name: 'Remove 1 3 b5 6 b7' }).click();
  await expect(tile.getByRole('button', { name: 'Remove?' })).toBeVisible();
  await tile.getByRole('button', { name: 'Done' }).click();
  expect(api.callsTo('PATCH /api/assignments')[0].body).toMatchObject({ id: 'a1', status: 'done' });
});

test("empty: Teacher's work says to tell the Coach chat", async ({ page }) => {
  await page.goto('/?view=items');
  await expect(page.getByRole('region', { name: "Teacher's work" }).getByText(/Tell the Coach chat what your teacher gave you/)).toBeVisible();
});

test("the breakdown's question has answers to tap; the first keeps the card, another reads it again", async ({ page, api }) => {
  const asking = { question: 'All 12 keys, or every scale?', questionOptions: ['All 12 keys', 'Every scale type'] };
  api.on('POST /api/chat', (_req, body) => ({
    stream: [{ type: 'assignment', draft: { ...sampleDraft(body.reread ?? body.messages.at(-1).content), ...(body.reread ? { title: 'Read again' } : asking) } }],
  }));
  await page.goto('/');
  await ask(page, '1 3 b5 6 b7 in all scales');
  const answers = coach(page).getByRole('group', { name: 'Answers' });
  await expect(answers.getByRole('button')).toHaveText(['All 12 keys', 'Every scale type', 'My own answer']);
  await answers.getByRole('button', { name: 'My own answer' }).click();
  await page.keyboard.type('Only the minor ones');
  await page.keyboard.press('Enter');
  await expect(coach(page).getByRole('heading', { name: 'Read again' })).toBeVisible();
  await expect(coach(page).getByRole('button', { name: 'Save to my sessions' })).toHaveCount(1); // it took the old card's place
  expect(api.callsTo('POST /api/chat')[1].body.reread).toBe('1 3 b5 6 b7 in all scales\n(All 12 keys, or every scale? Only the minor ones)');

  await ask2(page, '1 3 b5 6 b7 once more');
  await answers.getByRole('button', { name: 'All 12 keys' }).click();
  await expect(answers).toHaveCount(0);
  expect(api.callsTo('POST /api/chat')).toHaveLength(3);
});

test("a saved card stays saved after a refresh, so it can't be saved twice", async ({ page, api }) => {
  await page.goto('/');
  await ask(page, 'My teacher assigned 1 3 b5 6 b7 in all keys');
  await coach(page).getByRole('button', { name: 'Save to my sessions' }).click();
  await expect(coach(page).getByText(/Saved: 1 3 b5 6 b7/)).toBeVisible();
  await page.reload();
  await expect(coach(page).getByText(/Saved: 1 3 b5 6 b7/)).toBeVisible();
  await expect(coach(page).getByRole('button', { name: 'Save to my sessions' })).toHaveCount(0);
  expect(api.callsTo('POST /api/assignments')).toHaveLength(1);
});
