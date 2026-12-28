// FLOWS.md › 3. Practice session: start today's plan, go through each item, rate it and log it.

import { test, expect, practiseTwoMinutes } from './support/test';
import { daysAgoKey, logEntry } from './support/fixtures';
import type { Page } from '@playwright/test';

/** Go through every item, two minutes on each. */
async function playThrough(page: Page, topics: string[]) {
  for (const [i, topic] of topics.entries()) {
    await expect(page.getByRole('heading', { name: topic, level: 2 })).toBeVisible();
    await practiseTwoMinutes(page);
    await page.getByRole('button', { name: 'Done', exact: true }).click();
  }
}

async function rateAll(page: Page, topics: string[], stars = 4) {
  for (const topic of topics) {
    await page.getByRole('group', { name: `Rate ${topic}` }).getByRole('button', { name: `${stars} of 5` }).click();
  }
}

const TOPICS = ['Long tones', 'Major scales – all 12 keys', 'Blues licks in F'];

test("the day's first session sticks today's sticker on the streak calendar", async ({ page, api }) => {
  const yesterday = daysAgoKey(1);
  api.sessions = [{ topic: 'Long tones', minutesPracticed: 5, selfRating: 0, practicedAt: yesterday }];
  await page.goto('/');
  const tile = page.getByRole('region', { name: 'Streak' });
  const today = tile.locator('[aria-current="date"]');
  await expect(tile.getByText(/^1\s*day$/)).toBeVisible();
  await expect(today.getByRole('button')).toHaveCount(0);

  await page.getByRole('button', { name: 'Start session' }).click();
  await playThrough(page, TOPICS);
  await page.getByRole('button', { name: 'Log session' }).click();
  await today.scrollIntoViewIfNeeded();
  await expect(today.locator('.animate-stick')).toBeVisible();
  await expect(today.locator('.animate-stick')).toHaveCount(0); // plays once, then rests
  await expect(tile.getByText(/^2\s*days$/)).toBeVisible();
  await today.getByRole('button').click();
  await expect(page.getByRole('dialog')).toContainText('Blues licks in F');
});

test('happy path: play the plan, rate it, log it', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  await playThrough(page, TOPICS);

  await expect(page.getByText("Log today's session")).toBeVisible();
  // The rating is optional: you can log without one
  await expect(page.getByRole('button', { name: 'Log session' })).toBeEnabled();
  await rateAll(page, TOPICS);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session logged' })).toBeVisible();

  // Both writes happened, with every item and its rating
  const [notion] = api.callsTo('POST /api/log-session');
  const [history] = api.callsTo('POST /api/session-log');
  expect(notion.body.items.map((i: { topic: string }) => i.topic)).toEqual(TOPICS);
  expect(history.body.items.every((i: { selfRating: number }) => i.selfRating === 4)).toBe(true);

  // Straight back on Today: a message says it's logged, and the recap shows what you just did
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeInViewport();
  const message = page.getByRole('status').filter({ hasText: 'Session logged' });
  await expect(message).toHaveText('Session logged'); // nothing else
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Long tones')).toBeVisible();
  await message.getByRole('button', { name: 'Close' }).click();
  await expect(message).toHaveCount(0);
});

test('error: when saving fails you can retry, and only the failed part is sent again', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('POST /api/session-log', { status: 500, body: { error: 'Supabase is down' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await playThrough(page, TOPICS);
  await rateAll(page, TOPICS);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByText(/streak and week chart didn't save/)).toBeVisible();

  api.off('POST /api/session-log');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session logged' })).toBeVisible();
  // Notion was written once only: a second write would count the session twice
  expect(api.callsTo('POST /api/log-session')).toHaveLength(1);
  expect(api.callsTo('POST /api/session-log')).toHaveLength(2);
});

test('leaving mid-session asks in a pop-up before throwing work away @mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const exit = page.getByRole('button', { name: 'Exit session' });
  const popup = page.getByRole('dialog', { name: 'Exit this session?' });
  const item = page.getByRole('heading', { name: 'Major scales – all 12 keys', level: 2 });
  await exit.click();
  await expect(popup.getByText(/You've practiced 1 of 3 items/)).toBeVisible();
  for (const name of ['Close', 'Discard session', 'Log session']) {
    await popup.getByRole('button', { name }).click({ trial: true }); // on screen, nothing over it
  }

  // They fit: none is cut off at the pop-up's edge
  expect(await popup.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);

  await expect(popup.getByRole('button', { name: 'Log session' })).toBeFocused(); // not Discard

  // Closing it, with the X or Escape: same item, and the clock runs again
  await popup.getByRole('button', { name: 'Close' }).click();
  await expect(popup).toBeHidden();
  await expect(item).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause timer' })).toBeVisible();
  await exit.click();
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pause timer' })).toBeVisible();

  // A clock you paused yourself stays paused
  await page.getByRole('button', { name: 'Pause timer' }).click();
  await exit.click();
  await popup.getByRole('button', { name: 'Close' }).click();
  await expect(popup).toBeHidden();
  await expect(page.getByRole('button', { name: 'Pause timer' })).toHaveCount(0);

  await exit.click();
  await popup.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByText("Log today's session")).toBeVisible();
});

test('leaving mid-session: Discard goes back to Today without logging', async ({ page, api }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Exit session' }).click();
  await page.getByRole('dialog', { name: 'Exit this session?' }).getByRole('button', { name: 'Discard session' }).click();
  await expect(page.getByRole('button', { name: 'Start session' })).toBeVisible();
  expect(api.callsTo('POST /api/log-session')).toHaveLength(0);
});

test('leaving right after starting asks too, with nothing to log yet @mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Exit session' }).click();
  const popup = page.getByRole('dialog', { name: 'Exit this session?' });
  await expect(popup.getByText('Nothing to log yet: no item has 30 seconds of practice.')).toBeVisible();
  await expect(popup.getByRole('button', { name: 'Log session' })).toBeDisabled();
  await popup.getByRole('button', { name: 'Close' }).click();
  await expect(popup).toBeHidden();
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Exit session' }).click();
  await popup.getByRole('button', { name: 'Discard session' }).click();
  await expect(popup).toBeHidden();
  await expect(page.getByText('Item 1 of 3')).toHaveCount(0);
});

test('Done with an empty clock: the question takes the place of the bottom bar @mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  const bar = page.getByRole('region', { name: 'Practice controls' });
  await bar.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(bar.getByRole('alert')).toHaveText(/^Only 00:\d\d on the clock$/);
  await expect(bar.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(bar.getByRole('button', { name: 'Start metronome' })).toHaveCount(0);
  await expect(bar.getByRole('button')).toHaveCount(2);
  for (const name of ['Skip this item', 'Keep practicing']) {
    await bar.getByRole('button', { name }).click({ trial: true }); // on screen, nothing over it
  }
  // Keep practicing: the bar is back, on the same item
  await bar.getByRole('button', { name: 'Keep practicing' }).click();
  await expect(bar.getByRole('button', { name: 'Pause timer' })).toBeVisible();
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  // Skip: on to the next
  await bar.getByRole('button', { name: 'Done', exact: true }).click();
  await bar.getByRole('button', { name: 'Skip this item' }).click();
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Done', exact: true })).toBeVisible();
});

test('with the Coach open on a sideways tablet, Done stays clear of the panel', async ({ page }) => {
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const coach = page.getByRole('complementary', { name: 'Music Coach' });
  await expect(coach).toBeInViewport({ ratio: 1 }); // done sliding in
  const edge = (await coach.boundingBox())!.x;
  const done = page.getByRole('button', { name: 'Done', exact: true });
  await expect.poll(async () => { const b = (await done.boundingBox())!; return b.x + b.width; }).toBeLessThanOrEqual(edge);
  await done.click({ trial: true });
});

test('the practice bar: fits the screen, holds a tempo, and shows the beat and a paused clock @mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  const bar = page.getByRole('region', { name: 'Practice controls' });
  const right = async () => (await bar.boundingBox())!.x + (await bar.boundingBox())!.width;
  for (const name of ['Pause timer', 'Start metronome', 'Increase tempo', 'Show my note', 'Back', 'Done']) {
    const b = (await bar.getByRole('button', { name }).boundingBox())!;
    expect(b.x + b.width, name).toBeLessThanOrEqual(await right());
  }
  // The clock sits between Back and Done, and says how much time is left
  const [previous, clock, done] = await Promise.all(
    ['Back', 'Pause timer', 'Done'].map(async name => (await bar.getByRole('button', { name, exact: true }).boundingBox())!)
  );
  expect(clock.x).toBeGreaterThanOrEqual(previous.x + previous.width);
  expect(done.x).toBeGreaterThanOrEqual(clock.x + clock.width);
  expect([clock.height, done.height]).toEqual([previous.height, previous.height]);
  await expect(bar.getByRole('progressbar', { name: 'Time on this item' })).toHaveAttribute('aria-valuetext', /^\d+:\d\d left of \d+:00$/);
  // One tap is one step; holding keeps going, and letting go stops without an extra step
  const more = bar.getByRole('button', { name: 'Increase tempo' });
  await more.click();
  await expect(bar.getByText('104 BPM')).toBeVisible();
  await more.click({ delay: 900 });
  const held = await bar.getByText(/^\d+ BPM$/).textContent();
  expect(parseInt(held!)).toBeGreaterThan(108);
  await page.waitForTimeout(300);
  await expect(bar.getByText(held!, { exact: true })).toBeVisible();
  // Holding minus stops at the slowest tempo
  await bar.getByRole('button', { name: 'Decrease tempo' }).click({ delay: 4500 });
  await expect(bar.getByText('40 BPM')).toBeVisible();
  await more.click();
  await expect(bar.getByText('44 BPM')).toBeVisible();

  await bar.getByRole('button', { name: 'Start metronome' }).click();
  await expect(bar.locator('[data-beat=on]')).toHaveCount(1);
  await bar.getByRole('button', { name: 'Stop metronome' }).click();
  await expect(bar.locator('[data-beat=on]')).toHaveCount(0);

  await bar.getByRole('button', { name: 'Pause timer' }).click();
  await expect(bar.getByRole('button', { name: 'Start timer' })).toHaveAttribute('aria-pressed', 'false');
  // With the Coach open the bar is narrower: nothing runs under the panel
  if (page.viewportSize()!.width < 1024) return;
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  await expect.poll(async () => {
    const done = (await bar.getByRole('button', { name: 'Done', exact: true }).boundingBox())!;
    return done.x + done.width <= (await right());
  }).toBe(true);
});

test('the coach opens from the top of the session, beside Exit session @mobile', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  const coach = page.getByRole('button', { name: 'Coach', exact: true });
  await expect(coach).toHaveCount(1);
  const [a, b] = [(await coach.boundingBox())!, (await page.getByRole('button', { name: 'Exit session' }).boundingBox())!];
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(2);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  await coach.click();
  const panel = page.getByRole('complementary', { name: 'Music Coach' });
  await expect(panel.getByRole('button', { name: 'Close the coach' })).toBeInViewport();
  await panel.getByRole('button', { name: 'Close the coach' }).click();
  await expect(coach).toHaveAttribute('aria-expanded', 'false');
});

test('a refresh mid-session offers to resume where you were', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
  await page.reload();
  const resume = page.getByRole('button', { name: 'Resume · item 2 of 3' });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(page.getByRole('heading', { name: 'Major scales – all 12 keys', level: 2 })).toBeVisible();
});

test('keyboard only: start and move through the session without a mouse', async ({ page }) => {
  await page.goto('/');
  const start = page.getByRole('button', { name: 'Start session' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Item 1 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Skip this item' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
});

test("a card holding several keys: the log has the ones you practiced, to correct @mobile", async ({ page, api }) => {
  const set = {
    notionId: 'routine:assignment:a1:set',
    topic: '1 b3 5 6 b7 · 3 keys',
    minutes: 6,
    why: 'From your teacher. 3 keys today, about 2 min each: C F G.',
    isTechnique: true,
    routine: true,
    part: 'technique',
    key: 'Eb',
    assignment: { id: 'a1', formula: '1 b3 5 6 b7', shape: 'up', howTo: [], keys: ['Eb', 'Ab', 'Bb'] },
  };
  api.on('GET /api/generate-brief', () => ({ body: { ...sampleBriefWith(api.log, set) } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('heading', { name: set.topic, level: 2 })).toBeVisible();
  const second = page.getByRole('group', { name: "Today's keys" }).getByRole('button', { name: 'F', exact: true });
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toBeFocused(); // the switcher stays put from key to key
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  // Only F was open long enough; the first key was just passed through
  const keys = page.getByRole('group', { name: `Keys practiced on ${set.topic}` });
  const picked = keys.locator('[aria-pressed=true]');
  await expect(keys.getByRole('button')).toHaveText(['C', 'F', 'G']);
  await expect(picked).toHaveText(['F']);
  // None picked: nothing to log yet
  const save = page.getByRole('button', { name: 'Log session' });
  await picked.click();
  await expect(save).toBeDisabled();
  await expect(page.getByText(`Pick the keys you practiced on ${set.topic}.`)).toBeVisible();
  await keys.getByRole('button', { name: 'G' }).click();
  await keys.getByRole('button', { name: 'F' }).click();
  await expect(picked).toHaveText(['F', 'G']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await rateAll(page, [set.topic]);
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'Session logged' })).toBeVisible();

  const [history] = api.callsTo('POST /api/session-log');
  expect(history.body.items.map((i: { id: string; key: string; topic: string }) => [i.id, i.key, i.topic])).toEqual([
    ['routine:assignment:a1:Ab', 'Ab', '1 b3 5 6 b7 · F, G'],
    ['routine:assignment:a1:Bb', 'Bb', '1 b3 5 6 b7 · F, G'],
  ]);
});

test('a scale in two keys: each key you practiced is in the history, and the item counts once', async ({ page, api }) => {
  const topic = 'G aeolian scale – Autumn Leaves';
  const entry = logEntry('p1', topic, { concepts: ['aeolian'], pattern: 'straight', source: 'Coach', forTune: 'autumn-leaves' });
  api.log = [entry];
  // E was practiced last time and C skipped, so C leads today
  const item = { notionId: 'p1', topic, minutes: 6, why: 'For the A section.', variation: 'Root to top and back, slow and even, in E', isTechnique: true, part: 'technique', key: 'Eb', pattern: 'straight', lastPlayed: { G: '2026-12-24' } };
  api.on('GET /api/generate-brief', () => ({ body: { ...sampleBriefWith(api.log, item) } }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Root to top and back, slow and even', { exact: true })).toBeVisible();
  const today = page.getByRole('list', { name: "Today's keys" }).getByRole('button');
  await expect(today).toHaveText(['C', 'E']);
  await practiseTwoMinutes(page);
  await today.nth(1).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/in E$/);
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 2 * 60_000);
  await expect(page.getByRole('progressbar', { name: 'Time on this item' })).toHaveAttribute('aria-valuenow', /^6\d$/); // 4 of 6 min
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Keys practiced on/ }).locator('[aria-pressed=true]')).toHaveText(['C', 'E']);
  await page.getByRole('button', { name: 'Log session' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Session logged' })).toBeVisible();

  const [history] = api.callsTo('POST /api/session-log');
  expect(history.body.items.map((i: { id: string; key: string; minutesPracticed: number }) => [i.id, i.key, i.minutesPracticed])).toEqual([
    ['p1', 'Eb', 2],
    ['p1', 'G', 2],
  ]);
  const [totals] = api.callsTo('POST /api/log-session');
  expect(totals.body.items).toMatchObject([{ id: 'p1', minutesPracticed: 4, keys: ['Eb', 'G'] }]);
});

/** Today's plan with just one item. */
function sampleBriefWith(log: unknown[], item: object) {
  return { items: [item], totalMinutes: 6, weakestTopic: '', youtube: null, log, repeatWarning: false, coach: null, goalCheck: [] };
}

const sheetPage = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100"><rect width="800" height="1100" fill="white"/></svg>')}`;

test('a quiz weak spot shows its notes, and an attached page fits the screen it is on @mobile', async ({ page, api }) => {
  const teacher = logEntry('s1', 'Lesson etude', { source: 'Teacher', sheetMusicUrl: sheetPage });
  api.on('GET /api/generate-brief', {
    body: {
      totalMinutes: 8, weakestTopic: '', youtube: null, repeatWarning: false, coach: null, goalCheck: [],
      items: [
        {
          notionId: 'routine:quiz-weak:dm7', topic: 'Quiz weak spot: Name Dm7', minutes: 3, why: 'You missed this in the quiz 3 times.', isTechnique: true, routine: true, part: 'technique',
          notes: [{ notes: ['d/4', 'f/4', 'a/4', 'c/5'].map(key => ({ key, accidental: 0 })) }],
        },
        { notionId: 's1', topic: 'Lesson etude', minutes: 5, why: 'From your lesson.', isTechnique: false, part: 'technique' },
      ],
      log: [teacher],
    },
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await expect(page.locator('.vf-stavenote')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Hear it' })).toBeVisible();

  // The timer, the metronome and Done stay under a quarter of the screen
  const { width, height } = page.viewportSize()!;
  const bar = (await page.getByRole('region', { name: 'Practice controls' }).boundingBox())!;
  expect(bar.height).toBeLessThan(height / 4);

  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByRole('button', { name: 'Skip this item' }).click();
  const box = (await page.getByRole('button', { name: 'Enlarge the sheet music' }).boundingBox())!;
  if (width > height) {
    await expect(page.getByAltText(/bottom half/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  } else {
    const sheet = (await page.getByAltText('Sheet music excerpt for Lesson etude', { exact: true }).boundingBox())!;
    expect(sheet.width).toBeGreaterThan(box.width - 4);
    // Scrolled down the page, Coach and Exit session are still there
    await page.evaluate(() => scrollTo(0, 100));
    await expect(page.getByRole('button', { name: 'Exit session' })).toBeInViewport();
  }
});
