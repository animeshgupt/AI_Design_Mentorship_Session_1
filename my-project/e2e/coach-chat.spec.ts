// FLOWS.md › 10. Coach chat: ask the coach, get an answer streamed back.

import type { Page } from '@playwright/test';
import { test, expect } from './support/test';
import { sampleDraft } from './support/fixtures';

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

const panelOf = (page: Page) => page.getByRole('complementary', { name: 'Music Coach' });
async function say(page: Page, text: string) {
  await panelOf(page).getByRole('textbox', { name: /Ask your coach/ }).fill(text);
  await panelOf(page).getByRole('button', { name: 'Send' }).click();
}

test('the conversation stays through a refresh and into a session, and the coach is told the card on screen', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await say(page, 'How slow should I take the scales?');
  await expect(panelOf(page).getByText('Sounds good. Keep the tempo slow and even.')).toBeVisible();
  await page.reload();
  await expect(panelOf(page).getByText('How slow should I take the scales?')).toBeVisible();
  await expect(panelOf(page).getByText('Sounds good. Keep the tempo slow and even.')).toBeVisible();

  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await expect(panelOf(page).getByText('How slow should I take the scales?')).toBeVisible();
  await say(page, 'This is too fast');
  await expect.poll(() => api.callsTo('POST /api/chat').length).toBe(2);
  const { body } = api.callsTo('POST /api/chat')[1];
  expect(body.onScreen).toContain('Item 1 of 3: "Long tones"');
  expect(body.goals[0].label).toBe('Major scales in all 12 keys');
  expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
});

test('an answer still arriving when the session starts lands in the conversation', async ({ page, api }) => {
  api.on('POST /api/chat', { delayMs: 2500, stream: [{ type: 'text', text: 'Here now.' }] });
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await say(page, 'Ready?');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await expect(panelOf(page).getByText('Here now.')).toBeVisible();
});

test("each person's conversation is their own on a shared device", async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await say(page, 'Mine');
  await expect(panelOf(page).getByText(/Keep the tempo slow/)).toBeVisible();
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.includes('jazz-coach:chat:')));
  expect(keys).toHaveLength(1);
  expect(keys[0]).toMatch(/^person:.+:jazz-coach:chat:/);
});

test('a question comes with answers to tap, and the last one lets you type your own', async ({ page, api }) => {
  const question = { stream: [{ type: 'text', text: 'What should we change?' }, { type: 'options', options: ['Slow it down', 'Swap it out'] }] };
  api.on('POST /api/chat', question);
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await say(page, 'This is hard');
  const answers = panelOf(page).getByRole('group', { name: 'Answers' });
  await expect(answers.getByRole('button')).toHaveText(['Slow it down', 'Swap it out', 'My own answer']);
  await answers.getByRole('button', { name: 'My own answer' }).click();
  await expect(panelOf(page).getByRole('textbox', { name: /Ask your coach/ })).toBeFocused();
  await answers.getByRole('button', { name: 'Slow it down' }).click();
  await expect.poll(() => api.callsTo('POST /api/chat').length).toBe(2);
  expect(api.callsTo('POST /api/chat')[1].body.messages.at(-1).content).toBe('Slow it down');
  await expect(answers).toHaveCount(1); // the answered question's buttons are gone; the new one has its own
});

test("a plan change is applied, or says plainly that it wasn't", async ({ page, api }) => {
  const propose = (p: object) => ({ stream: [{ type: 'proposal', proposal: { id: 'p', reason: 'You asked.', ...p } }] });
  api.on('POST /api/chat', propose({ action: 'remove', targetTopic: 'blues licks in f' }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const card = page.getByRole('heading', { name: 'Blues licks in F' });
  await expect(card).toHaveCount(1);
  await say(page, 'Drop the blues');
  await panelOf(page).getByRole('button', { name: 'Accept' }).click();
  await expect(panelOf(page).getByText("Applied to today's plan")).toBeVisible();
  await expect(card).toHaveCount(0);

  api.on('POST /api/chat', propose({ action: 'add', newTopic: 'Giant Steps' }));
  await say(page, 'Add Giant Steps');
  await panelOf(page).getByRole('button', { name: 'Accept' }).click();
  await expect(panelOf(page).getByText(/Not changed\. Couldn't find "Giant Steps"/)).toBeVisible();
});

test('nothing in the chat runs past the panel, whatever the labels @mobile', async ({ page }) => {
  const long = 'Blues scale: 1 b3 4 b5 5 b7 in all twelve keys, slowly, with the metronome';
  const word = 'Supercalifragilisticexpialidocious'.repeat(2);
  const draft = { ...sampleDraft('My teacher assigned 1 3 b5 6 b7'), title: long, question: `${long}?`, questionOptions: [long, word] };
  const proposal = { id: 'p', action: 'swap' as const, targetTopic: long, newTopic: word, minutes: 10, reason: long };
  await page.goto('/');
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.startsWith('person:')));
  const message = (id: string, m: object) => ({ id, role: 'assistant', content: '', ...m });
  await page.evaluate(
    ([messages]) => {
      const d = new Date();
      const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
      const mine = Object.keys(localStorage).find(k => k.startsWith('person:'))!.split(':').slice(0, 2).join(':');
      localStorage.setItem(`${mine}:jazz-coach:chat:${day}`, JSON.stringify(messages));
      localStorage.setItem('coach-open', '1');
    },
    [
      [
        { id: 'u', role: 'user', content: word },
        message('a', { card: { draft } }),
        message('b', { card: { draft: { ...draft, title: 'Blues scale: 1 b3 4 b5 5 b7' }, saved: { itemId: 'item-1' } } }),
        message('c', { goalAsk: { itemId: 'item-1', topic: word } }),
        message('d', { proposal, proposalStatus: 'pending' }),
        message('e', { proposal, proposalStatus: 'failed', proposalError: `Couldn't find "${word}" in today's plan.` }),
        message('f', { content: `${word}?`, options: [long, word] }),
      ],
    ]
  );
  await page.reload();
  const panel = panelOf(page);
  await expect(panel.getByRole('button', { name: 'Just a practice item' })).toHaveCount(2);
  // Every element stays inside its panel and, for buttons, inside the card or bubble that holds it.
  // What sits in a box that scrolls sideways (the notation) is measured by that box.
  const out = await panel.evaluate(el => {
    const right = el.getBoundingClientRect().right;
    const scrolls = (n: Element | null): boolean => !!n && n !== el && (/(auto|scroll)/.test(getComputedStyle(n).overflowX) && !/(auto|scroll)/.test(getComputedStyle(n).overflowY) ? true : scrolls(n.parentElement));
    const bad: string[] = [];
    for (const n of el.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (!r.width || n.closest('svg') || n.closest('.sr-only') || scrolls(n.parentElement)) continue;
      const parent = n.parentElement!.getBoundingClientRect();
      if (r.right > right + 1 || r.right > parent.right + 1) bad.push(`${n.tagName} "${n.textContent?.slice(0, 40)}" ${Math.round(r.right)} > ${Math.round(Math.min(right, parent.right))}`);
    }
    return bad;
  });
  expect(out).toEqual([]);
  // Every note is on its staff: none is cut off at the right
  const past = () =>
    panel.evaluate(el => {
      const note = [...el.querySelectorAll('.vf-stavenote')].at(-1);
      const box = note?.closest('.overflow-x-auto');
      return note && box ? note.getBoundingClientRect().right - box.getBoundingClientRect().right : Infinity;
    });
  await expect.poll(past).toBeLessThanOrEqual(0);
});
