// FLOWS.md › Weekly review: the Thursday run shows in the Coach panel, not on Today, and reads as plain text.

import { test, expect } from './support/test';

test('the Thursday review stays off Today, and in the Coach panel shows no Markdown marks and keeps its line breaks @mobile', async ({ page, api }) => {
  api.on('GET /api/coach/weekly', {
    body: {
      review: {
        id: 'review-1',
        createdAt: new Date().toISOString(),
        source: 'auto',
        summary: 'A steady week on **Autumn Leaves**.\n\n**Quiz weak spots:** you missed D# and F# twice each.',
        proposals: [
          { id: 'p1', kind: 'review', goalId: 'g1', part: null, label: 'Look back at Autumn Leaves in 7 days', reason: 'Step 1 of 21 is **not done** yet', proposal: { kind: 'review' } },
        ],
      },
    },
  });
  await page.goto('/');
  // Loaded once, in the closed Coach panel, and nowhere on Today
  const text = page.getByText('Quiz weak spots: you missed D# and F# twice each.');
  await expect(text).toHaveCount(1);
  await expect(text).not.toBeInViewport();
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const card = page.getByRole('complementary', { name: 'Music Coach' }).getByRole('region', { name: 'Weekly review' });
  await expect(card.getByText('Quiz weak spots: you missed D# and F# twice each.')).toBeVisible();
  await expect(card.getByText('Step 1 of 21 is not done yet')).toBeVisible();
  await expect(card).not.toContainText('**');
  await expect(card.getByText('A steady week on Autumn Leaves.')).toHaveCSS('white-space', 'pre-line');
});

test('the Coach panel shows the latest review by itself, and the chat scrolls under it @mobile', async ({ page, api }) => {
  api.on('GET /api/coach/weekly', {
    body: {
      review: {
        id: 'review-2',
        createdAt: new Date().toISOString(),
        source: 'asked',
        summary: Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1} of a long review.`).join('\n\n'),
        proposals: [{ id: 'p1', kind: 'review', goalId: 'g1', part: null, label: 'Look back at Autumn Leaves in 7 days', reason: 'Not started yet', proposal: { kind: 'review' } }],
      },
    },
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  const review = panel.getByRole('region', { name: 'Weekly review' });
  await expect(review.getByText('Paragraph 1 of a long review.')).toBeVisible();
  await expect(panel.getByRole('button', { name: /review/i })).toHaveCount(0);
  const box = panel.getByRole('textbox', { name: /Ask your coach/ });
  await expect(box).toBeInViewport();
  // The suggestions are a scroll away, and applying one saves it
  await review.getByRole('button', { name: 'Apply' }).click();
  await expect(review.getByText('Applied')).toBeVisible();
  expect(api.callsTo('POST /api/coach/weekly')[0].body.apply).toEqual({ kind: 'review' });
  // Opening the panel never runs a new review
  expect(api.callsTo('POST /api/coach/weekly')).toHaveLength(1);

  // A long message grows the box; the answer scrolls into view and the box goes back to one line
  const oneLine = (await box.boundingBox())!.height;
  await box.fill('First line\nSecond line\nThird line');
  expect((await box.boundingBox())!.height).toBeGreaterThan(oneLine);
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText('Sounds good. Keep the tempo slow and even.')).toBeInViewport();
  expect((await box.boundingBox())!.height).toBe(oneLine);
});
