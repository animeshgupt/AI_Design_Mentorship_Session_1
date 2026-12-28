// FLOWS.md › 2. Today's plan: it builds itself when you open the app, you adjust it, and it
// survives a refresh.

import { test, expect, practiseTwoMinutes } from './support/test';
import { daysAgoKey, logEntry, sampleBrief, sampleLog, todayKey } from './support/fixtures';

const session = (page: import('@playwright/test').Page) => page.getByRole('region', { name: 'Session', exact: true });
const cards = (tile: import('@playwright/test').Locator) =>
  tile.getByRole('list', { name: 'Session items' }).getByRole('listitem');

test('happy path: the plan builds itself and you can adjust it', async ({ page, api }) => {
  await page.goto('/');
  const tile = session(page);
  await expect(tile.getByRole('heading', { name: 'Long tones' })).toBeVisible();
  await expect(cards(tile)).toHaveCount(3);
  await expect(tile.getByText(/^20\s*min$/)).toBeVisible();

  // The cards only show what's coming; Edit brings the controls
  await expect(tile.getByRole('button', { name: /^(Remove|Reorder|Increase minutes for) / })).toHaveCount(0);
  await tile.getByRole('button', { name: 'Edit', exact: true }).click();

  // More minutes on one item: the total follows
  await tile.getByRole('button', { name: 'Increase minutes for Long tones' }).click();
  await expect(tile.getByText(/^21\s*min$/)).toBeVisible();

  // Remove an item
  await tile.getByRole('button', { name: 'Remove Blues licks in F' }).click();
  await expect(tile.getByRole('heading', { name: 'Blues licks in F' })).toHaveCount(0);
  await expect(cards(tile)).toHaveCount(2);
  await tile.getByRole('button', { name: 'Done editing' }).click();
  await expect(tile.getByRole('button', { name: /^Remove / })).toHaveCount(0);
  await expect(tile.getByText('6 min', { exact: true })).toBeVisible();

  // The edited plan is kept on refresh, without asking Claude again
  const builds = api.callsTo('GET /api/generate-brief').length;
  await page.reload();
  await expect(cards(session(page))).toHaveCount(2);
  expect(api.callsTo('GET /api/generate-brief').length).toBe(builds);
});

test('regenerate asks for a fresh plan', async ({ page, api }) => {
  await page.goto('/');
  await expect(cards(session(page))).toHaveCount(3);
  await session(page).getByRole('button', { name: 'Regenerate' }).click();
  await expect.poll(() => api.callsTo('GET /api/generate-brief').length).toBe(2);
  await expect(cards(session(page))).toHaveCount(3);
});

test('goals sit above the session, and Regenerate and Start session are side by side @mobile', async ({ page }) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone has the session bar instead (session-bar.spec.ts)');
  await page.goto('/');
  const start = await session(page).getByRole('button', { name: 'Start session' }).boundingBox();
  const again = await session(page).getByRole('button', { name: 'Regenerate' }).boundingBox();
  const goals = await page.getByRole('region', { name: 'Goals' }).boundingBox();
  const tile = await session(page).boundingBox();
  expect(goals!.y + goals!.height).toBeLessThanOrEqual(tile!.y);
  expect(again!.y).toBe(start!.y);
  expect(again!.height).toBe(start!.height);
  expect(start!.x - (again!.x + again!.width)).toBeLessThanOrEqual(12);
});

test('loading: a placeholder shows while the plan is built', async ({ page, api }) => {
  api.on('GET /api/generate-brief', () => ({ delayMs: 1500, body: { error: 'slow' }, status: 500 }));
  await page.goto('/');
  await expect(page.getByText('Your coach is reading your recent sessions and notes…')).toBeVisible();
  await expect(session(page).locator('[aria-busy="true"]')).toBeVisible();
});

test('error: a failed build says so and offers Try again', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/generate-brief', { status: 500, body: { error: 'Claude is unavailable' } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Couldn't build today's plan" })).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'Claude is unavailable' })).toBeVisible();

  // Recover: the next try works
  api.off('GET /api/generate-brief');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(cards(session(page))).toHaveCount(3);
});

test('network failure while building shows an error, not a blank tile', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the aborted request is logged' });
  api.on('GET /api/generate-brief', { abort: true });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: "Couldn't build today's plan" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('empty: a brand-new user with nothing logged still gets a working Today page', async ({ page, api }) => {
  api.log = [];
  api.goals = [];
  api.sessions = [];
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Streak' }).getByText('No sessions yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Nothing logged yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add a goal to slot 1' })).toBeVisible();
});

test('already practised today: shows the recap instead of building a plan', async ({ page, api }) => {
  api.sessions = [
    { topic: 'Long tones', minutesPracticed: 10, selfRating: 4, practicedAt: todayKey() },
    { topic: 'Blues licks in F', minutesPracticed: 5, selfRating: 3, practicedAt: daysAgoKey(1) },
  ];
  await page.goto('/');
  await expect(page.getByRole('region', { name: 'Last session' }).getByText('Long tones')).toBeVisible();
  await expect(session(page).getByRole('button', { name: 'Start session' })).toHaveCount(0);
  expect(api.callsTo('GET /api/generate-brief')).toHaveLength(0);
});

test('Last session lists the items that fit the card, with an item in many keys as one row @mobile', async ({ page, api }) => {
  const row = (topic: string, minutesPracticed: number) => ({ topic, minutesPracticed, selfRating: 0, practicedAt: daysAgoKey(1) });
  api.sessions = [
    row('Fun ending', 1),
    ...Array.from({ length: 12 }, () => row('1 b3 5 6 b7 · 12 keys', 1)),
    ...Array.from({ length: 18 }, (_, i) => row(`Item ${i + 1}`, 2)),
  ];
  await page.goto('/');
  const tile = page.getByRole('region', { name: 'Last session' });
  await expect(tile.getByRole('listitem').nth(1)).toHaveText('1 b3 5 6 b7 · 12 keys12m');
  await expect(tile.getByText('49')).toHaveCount(0); // no session total

  const { whole, cut, free, rowHeight } = await tile.getByRole('list').evaluate(ul => {
    const box = ul.getBoundingClientRect();
    const rows = [...ul.children].map(li => li.getBoundingClientRect()).filter(r => r.left < box.right - 1);
    const inside = rows.filter(r => r.bottom <= box.bottom + 0.5);
    return { whole: inside.length, cut: rows.length - inside.length, free: box.bottom - inside[inside.length - 1].bottom, rowHeight: rows[1].top - rows[0].top };
  });
  expect(whole).toBeGreaterThanOrEqual(5);
  expect(cut).toBe(0);
  expect(free).toBeLessThan(rowHeight); // no room left for one more
});

test('This week: the chart fills the card, and tapping a bar shows that day @mobile', async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-26T12:00:00')); // a Saturday
  const row = (topic: string, minutesPracticed: number, day: number) => ({ topic, minutesPracticed, selfRating: 0, practicedAt: `2026-12-${day}` });
  api.sessions = [row('Autumn Leaves', 26, 22), row('Major scales', 12, 22), row('Recordame', 18, 25)];
  await page.goto('/');
  const tile = page.getByRole('region', { name: 'This week' });
  await expect(tile.getByText('2/6 days')).toBeVisible();
  await expect(tile.getByText(/of 180/)).toHaveCount(0);

  // The chart starts right under the title and ends just above the bottom edge
  const chart = tile.getByRole('list', { name: 'Minutes practiced per day this week' });
  const [card, box] = [(await tile.boundingBox())!, (await chart.boundingBox())!];
  expect(box.height).toBeGreaterThanOrEqual(128);
  expect(box.y - card.y).toBeLessThan(90);
  expect(card.y + card.height - box.y - box.height).toBeLessThan(70);

  await tile.getByRole('button', { name: 'Tue: 38 minutes' }).click();
  const day = page.getByRole('dialog', { name: 'December 22' });
  await expect(day).toContainText('38 min');
  await expect(day.getByRole('listitem')).toHaveText([/^Autumn Leaves\s*26m$/, /^Major scales\s*12m$/]);
  await page.keyboard.press('Escape');
  await expect(day).toHaveCount(0);

  await tile.getByRole('button', { name: 'Thu: lesson day' }).click();
  await expect(page.getByRole('dialog', { name: 'December 24' })).toContainText('Lesson day');
});

test('Streak is this month as a calendar, with a sticker on each practiced day', async ({ page, api }) => {
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00'));
  const played = (day: number) => ({ topic: 'x', minutesPracticed: 5, selfRating: 0, practicedAt: `2026-12-${day}` });
  api.sessions = [22, 23, 24, 26, 27].map(played);
  const svg = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="tomato"/></svg>';
  api.dayTunes = {
    '2026-12-22': { title: 'Autumn Leaves', covers: [svg] },
    '2026-12-26': { title: 'Recordame', covers: ['https://covers.test/missing.jpg', svg] },
    '2026-12-27': { title: 'Airegin', covers: ['https://covers.test/missing.jpg'] },
  };
  await page.goto('/');
  const tile = page.getByRole('region', { name: 'Streak' });
  await expect(tile.getByText(/^2\s*days$/)).toBeVisible();
  const days = tile.getByRole('list', { name: 'December 2026' }).getByRole('listitem');
  await expect(days).toHaveCount(31);
  await expect(tile.locator('[aria-current="date"]')).toContainText('27');
  // A cover, a fallback for one that won't load, and a note when nothing loads or there was no tune
  await tile.scrollIntoViewIfNeeded();
  const sticker = (name: string) => days.getByRole('button', { name, exact: true });
  await expect(sticker('December 22, practiced Autumn Leaves').locator('img')).toHaveAttribute('src', svg);
  await expect(sticker('December 26, practiced Recordame').locator('img')).toHaveAttribute('src', svg);
  await expect(sticker('December 27, practiced Airegin').locator('svg')).toBeVisible();
  await expect(sticker('December 23, practiced').locator('svg')).toBeVisible();
  await expect(days.getByRole('button')).toHaveCount(5);

  // Tapping a sticker shows that day
  await sticker('December 22, practiced Autumn Leaves').click();
  const card = page.getByRole('dialog', { name: 'December 22' });
  await expect(card).toContainText('5 min');
  await expect(card.getByRole('listitem')).toHaveText([/^x\s*5m$/]);
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
});

test.describe('in the evening, west of UTC', () => {
  test.use({ timezoneId: 'America/Chicago' });

  test('the plan request carries your time zone, so the server plans for today and not tomorrow', async ({ page, api }) => {
    const cookies: (string | null)[] = [];
    const answer = sampleBrief(api.log);
    api.on('GET /api/generate-brief', async req => {
      cookies.push(await req.headerValue('cookie'));
      return { body: answer };
    });
    await page.goto('/');
    await expect(cards(session(page))).toHaveCount(3);
    expect(cookies[0]).toContain('time-zone=America%2FChicago');
  });
});

test('more items than fit: one row of cards that scrolls sideways and still reorders @mobile', async ({ page, api }) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone lists them (next test)');
  const brief = sampleBrief(sampleLog());
  brief.items = Array.from({ length: 8 }, (_, i) => ({ ...brief.items[0], notionId: `item-${i}`, topic: `Long tones ${i + 1}` }));
  api.on('GET /api/generate-brief', { body: brief });
  await page.goto('/');
  const row = session(page).getByRole('list', { name: 'Session items' });
  const cards = row.getByRole('listitem');
  await expect(cards).toHaveCount(8);

  // One row, wider than the tile; the page itself doesn't scroll sideways
  const tops = await cards.evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await row.scrollIntoViewIfNeeded();
  await expect(cards.last()).not.toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

  // Scroll to the end of the row
  await row.evaluate(el => el.scrollTo({ left: el.scrollWidth }));
  await expect(cards.last()).toBeInViewport({ ratio: 0.9 });

  // Move the last card one place left with the keyboard
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await row.getByRole('button', { name: /^Reorder Long tones 8/ }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await expect(cards.last().getByRole('heading')).toHaveText('Long tones 7');
});

test('on a phone the cards are a list, one under the other, that scrolls down and reorders by dragging @mobile', async ({ page, api }) => {
  test.skip(page.viewportSize()!.width >= 640, 'wider screens keep one row');
  const brief = sampleBrief(sampleLog());
  brief.items = Array.from({ length: 8 }, (_, i) => ({ ...brief.items[0], notionId: `item-${i}`, topic: `Long tones ${i + 1}` }));
  api.on('GET /api/generate-brief', { body: brief });
  await page.goto('/');
  await page.getByRole('button', { name: /Show details$/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Session', exact: true });
  const cards = sheet.getByRole('list', { name: 'Session items' }).getByRole('listitem');
  await expect(cards).toHaveCount(8);
  await page.waitForTimeout(500); // the sheet slides up

  // Same left edge and width, each below the one before, and nothing to scroll sideways
  const boxes = await cards.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON() as DOMRect));
  expect(new Set(boxes.map(b => `${Math.round(b.left)} ${Math.round(b.width)}`)).size).toBe(1);
  boxes.slice(1).forEach((b, i) => expect(b.top).toBeGreaterThanOrEqual(boxes[i].bottom));
  expect(await sheet.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

  // Dragging to the bottom edge scrolls to the end of the sheet, not past it
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const end = await sheet.evaluate(el => el.scrollHeight - el.clientHeight);
  expect(end).toBeGreaterThan(0);
  const from = (await cards.first().getByRole('button', { name: /^Reorder/ }).boundingBox())!;
  const x = from.x + from.width / 2;
  const bottom = page.viewportSize()!.height;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, bottom / 2, { steps: 8 });
  await page.mouse.move(x, bottom - 10, { steps: 8 });
  await expect.poll(() => sheet.evaluate(el => el.scrollTop)).toBeGreaterThanOrEqual(end - 1);
  await page.waitForTimeout(500);
  expect(await sheet.evaluate(el => el.scrollTop)).toBeLessThanOrEqual(end + 1);
  await page.mouse.up();
  await expect(cards.last().getByRole('heading')).toHaveText('Long tones 1');
});

test('dragging a card to the edge scrolls the row to its end, not past it @mobile', async ({ page, api }) => {
  test.skip(page.viewportSize()!.width < 640, 'a phone lists them (the test above)');
  const brief = sampleBrief(sampleLog());
  brief.items = Array.from({ length: 8 }, (_, i) => ({ ...brief.items[0], notionId: `item-${i}`, topic: `Long tones ${i + 1}` }));
  api.on('GET /api/generate-brief', { body: brief });
  await page.goto('/');
  const row = session(page).getByRole('list', { name: 'Session items' });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const grip = row.getByRole('button', { name: /^Reorder Long tones 1/ });
  await grip.scrollIntoViewIfNeeded();
  const from = (await grip.boundingBox())!;
  const edge = (await row.boundingBox())!;
  const end = await row.evaluate(el => el.scrollWidth - el.clientWidth);
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2, y, { steps: 8 });
  await page.mouse.move(edge.x + edge.width - 10, y, { steps: 8 });
  await expect.poll(() => row.evaluate(el => el.scrollLeft)).toBeGreaterThanOrEqual(end - 1);
  await page.waitForTimeout(500);
  expect(await row.evaluate(el => el.scrollLeft)).toBeLessThanOrEqual(end + 1);
  await page.mouse.up();
  await expect(row.getByRole('listitem').last().getByRole('heading')).toHaveText('Long tones 1');
});

test("the month's coach is used up: a plain plan, and when the coach is back", async ({ page, api }) => {
  const paused = "You've used this month's coach. It's back on January 1. Everything else still works.";
  api.on('GET /api/generate-brief', { body: { ...sampleBrief(api.log), coachPaused: paused } });
  await page.goto('/');
  await expect(session(page).getByText(paused)).toBeVisible();
  await expect(cards(session(page))).toHaveCount(3);
});

test('each card has its own bar, as wide as the card (beside it on a phone), with even space around it @mobile', async ({ page, api }) => {
  tunePlan(api);
  await page.goto('/');
  const phone = page.viewportSize()!.width < 640;
  if (phone) await page.getByRole('button', { name: /Show details$/ }).click();
  const root = page.getByRole(phone ? 'dialog' : 'region', { name: 'Session', exact: true });
  const cards = root.getByRole('list', { name: 'Session items' }).getByRole('listitem');
  await expect(cards).toHaveCount(4);
  await page.waitForTimeout(500); // the phone's sheet slides up
  const box = async (l: import('@playwright/test').Locator) => (await l.boundingBox())!;
  const start = await box(root.getByRole('button', { name: 'Start session' }));
  for (const card of await cards.all()) {
    const [bar, face] = [await box(card.locator('[data-bar]')), await box(card.getByRole('button', { name: /^Details for/ }))];
    if (phone) {
      expect(bar.height).toBeCloseTo(face.height, 0);
      expect(face.x - (bar.x + bar.width)).toBeCloseTo(12, 0);
      continue;
    }
    expect(bar.x).toBeCloseTo(face.x, 0);
    expect(bar.width).toBeCloseTo(face.width, 0);
    expect(face.y - (bar.y + bar.height)).toBeCloseTo(20, 0);
    expect(bar.y - (start.y + start.height)).toBeCloseTo(20, 0);
  }
});

/** Autumn Leaves with three drills, as a plan for a tune goal comes back. */
function tunePlan(api: import('./support/mockApi').MockApi) {
  const drill = { forTune: 'autumn-leaves', source: 'Coach' } as const;
  api.log = [
    logEntry('tones', 'Long tones', { timesPracticed: 4, lastPracticed: daysAgoKey(2), selfRating: 3 }),
    logEntry('scale', 'G aeolian scale – Autumn Leaves', { ...drill, concepts: ['aeolian'], pattern: 'straight' }),
    logEntry('major', 'Bb major II–V–I – Autumn Leaves', { ...drill, concepts: ['ii-v-i-major'], pattern: 'arpeggios', timesPracticed: 2, lastPracticed: daysAgoKey(1), selfRating: 3 }),
    logEntry('minor', 'G minor II–V–I – Autumn Leaves', { ...drill, concepts: ['ii-v-i-minor'], pattern: 'arpeggios', timesPracticed: 1, lastPracticed: daysAgoKey(1), selfRating: 2 }),
    logEntry('blues', 'Blues scale'),
    logEntry('tune', 'Autumn Leaves', { tune: 'autumn-leaves', timesPracticed: 1, lastPracticed: daysAgoKey(1), selfRating: 1 }),
  ];
  const minutes = [5, 3, 3, 4, 3, 10];
  const items = api.log.map((e, i) => ({
    notionId: e.id,
    topic: e.topic,
    minutes: minutes[i],
    why: e.id === 'scale' ? 'The home sound, under most of the tune.' : `Why ${e.id}`,
    isTechnique: !['tones', 'tune'].includes(e.id),
    part: e.id === 'tones' ? ('warmup' as const) : e.id === 'tune' ? ('new' as const) : ('technique' as const),
  }));
  api.on('GET /api/generate-brief', {
    body: { ...sampleBrief(api.log), items, totalMinutes: 28, tunes: { 'autumn-leaves': { recording: true, chords: true } } },
  });
}

test("a tune's drills share one card, and a tap on it shows each one @mobile", async ({ page, api }) => {
  tunePlan(api);
  await page.goto('/');
  const phone = page.viewportSize()!.width < 640;
  if (phone) await page.getByRole('button', { name: /Show details$/ }).click();
  const root = page.getByRole(phone ? 'dialog' : 'region', { name: 'Session', exact: true });
  const cards = root.getByRole('list', { name: 'Session items' });
  await expect(root.getByText(/items/)).toHaveCount(0); // the top line is the title and the minutes
  await expect(cards.getByRole('heading')).toHaveText(['Long tones', 'Autumn Leaves drills', 'Blues scale', 'Autumn Leaves']);
  await expect(cards.getByText('10 min')).toHaveCount(2); // the three drills together, and the tune
  await expect(cards.getByText('E aeolian, G major II–V–I, E minor II–V–I')).toBeVisible();
  await expect(cards.getByText('1 new')).toBeVisible();
  // Ratings and dates wait for a tap
  await expect(cards.getByText('Yesterday')).toHaveCount(0);

  await cards.getByRole('button', { name: 'Details for Autumn Leaves drills' }).click();
  const details = page.getByRole('dialog', { name: 'Autumn Leaves drills' });
  await expect(details.getByText('The home sound, under most of the tune.')).toBeVisible();
  await expect(details.getByLabel('Rated 2 of 5')).toBeVisible();
  await expect(details.getByText(/Yesterday · played once/)).toBeVisible();
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(details).toHaveCount(0);

  // Editing keeps the same cards at the same size; the drills' minutes change, and go, together
  const sizes = () => cards.getByRole('listitem').evaluateAll(els => els.map(e => [(e as HTMLElement).offsetWidth, (e as HTMLElement).offsetHeight]));
  const before = await sizes();
  await root.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(cards.getByRole('button', { name: 'Remove Autumn Leaves drills' })).toBeVisible();
  expect(await sizes()).toEqual(before);
  // Nothing sticks out of a card, with a finger's bigger buttons too
  expect(await cards.getByRole('listitem').evaluateAll(els => els.every(li => [...li.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= li.getBoundingClientRect().right)))).toBe(true);
  await cards.getByRole('button', { name: 'Increase minutes for Autumn Leaves drills' }).click();
  await expect(cards.getByText('11 min')).toBeVisible();
  await expect(root.getByText(/^29\s*min$/)).toBeVisible();
  await cards.getByRole('button', { name: 'Remove Blues scale' }).click();
  await root.getByRole('button', { name: 'Done editing' }).click();
  await expect(cards.getByRole('heading')).toHaveText(['Long tones', 'Autumn Leaves drills', 'Autumn Leaves']);

  // They're still played one at a time
  await root.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByText('Item 1 of 5')).toBeVisible();
});

test("moving or removing a tune's drills takes all of them", async ({ page, api }) => {
  tunePlan(api);
  await page.goto('/');
  const cards = session(page).getByRole('list', { name: 'Session items' });
  await session(page).getByRole('button', { name: 'Edit', exact: true }).click();
  await cards.getByRole('button', { name: /^Reorder Autumn Leaves drills/ }).focus();
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await page.keyboard.press('Space');
  await expect(cards.getByRole('heading')).toHaveText(['Long tones', 'Blues scale', 'Autumn Leaves drills', 'Autumn Leaves']);
  await cards.getByRole('button', { name: 'Remove Autumn Leaves drills' }).click();
  await expect(cards.getByRole('heading')).toHaveText(['Long tones', 'Blues scale', 'Autumn Leaves']);
});

test('the top line never overlaps while a session is in progress', async ({ page }) => {
  await page.goto('/');
  await session(page).getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.reload();
  const over = session(page).getByRole('button', { name: 'Start over' });
  for (const width of [640, 744, 834, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const minutes = (await session(page).getByText(/^20\s*min$/).boundingBox())!;
    const resume = (await session(page).getByRole('button', { name: /^Resume/ }).boundingBox())!;
    const tile = (await session(page).boundingBox())!;
    expect(minutes.x + minutes.width, `at ${width}`).toBeLessThanOrEqual((await over.boundingBox())!.x);
    expect(resume.x + resume.width, `at ${width}`).toBeLessThanOrEqual(tile.x + tile.width);
  }
});

test('a session in progress has its own copy of the plan, so Edit waits until you start over', async ({ page }) => {
  await page.goto('/');
  await session(page).getByRole('button', { name: 'Start session' }).click();
  await practiseTwoMinutes(page);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.reload();
  await expect(session(page).getByRole('button', { name: 'Resume · item 2 of 3' })).toBeVisible();
  await expect(session(page).getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await session(page).getByRole('button', { name: 'Start over' }).click();
  await expect(session(page).getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
});
