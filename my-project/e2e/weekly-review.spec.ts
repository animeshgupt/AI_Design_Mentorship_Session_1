// FLOWS.md › Weekly review: the Thursday run, shown on Today, reads as plain text.

import { test, expect } from './support/test';

test('the review on Today shows no Markdown marks and keeps its line breaks @mobile', async ({ page, api }) => {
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
  const card = page.getByRole('region', { name: 'Weekly review for your lesson' });
  await expect(card.getByText('Quiz weak spots: you missed D# and F# twice each.')).toBeVisible();
  await expect(card.getByText('Step 1 of 21 is not done yet')).toBeVisible();
  await expect(card).not.toContainText('**');
  await expect(card.getByText('A steady week on Autumn Leaves.')).toHaveCSS('white-space', 'pre-line');
});
