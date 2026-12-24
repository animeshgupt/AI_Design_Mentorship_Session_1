// FLOWS.md › 2. Today's plan, the pre-session check: what each item needs in front of you, and
// what's missing, before you start.

import { test, expect } from './support/test';
import { logEntry, sampleBrief } from './support/fixtures';
import type { MockApi } from './support/mockApi';

type Page = import('@playwright/test').Page;
const isPhone = (page: Page) => page.viewportSize()!.width < 640;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SHEET = `data:image/png;base64,${PNG.toString('base64')}`;

/** A scale the app writes out, a tune with everything, and a teacher's licks with no page to read from. */
function setPlan(api: MockApi) {
  api.log = [
    logEntry('scale', 'C dorian scale', { concepts: ['dorian'], pattern: 'straight' }),
    logEntry('tune', 'Airegin', { tune: 'airegin' }),
    logEntry('licks', 'Blues licks in F', { source: 'Teacher' }),
  ];
  const item = (notionId: string, topic: string, isTechnique: boolean, part: 'technique' | 'new' | 'fun') => ({ notionId, topic, minutes: 10, why: 'Today', isTechnique, part });
  api.on('GET /api/generate-brief', {
    body: {
      ...sampleBrief(api.log),
      weakestTopic: '',
      items: [item('licks', 'Blues licks in F', true, 'technique'), item('scale', 'C dorian scale', true, 'technique'), item('tune', 'Airegin', false, 'new')],
      totalMinutes: 30,
      tunes: { airegin: { recording: true, chords: true } },
    },
  });
}

/** The plan: the tile, or on a phone the sheet behind the bar. */
async function openPlan(page: Page) {
  await page.goto('/');
  if (!isPhone(page)) return page.getByRole('region', { name: 'Session', exact: true });
  const bar = page.getByRole('region', { name: 'Session bar' });
  await expect(bar.getByText('No sheet music')).toBeVisible();
  await bar.getByRole('button', { name: /Show details$/ }).click();
  return page.getByRole('dialog', { name: 'Session' });
}

test('@mobile flags what is missing, on the list and on its card', async ({ page, api }) => {
  setPlan(api);
  const plan = await openPlan(page);
  const missing = plan.getByRole('list', { name: 'Missing for this session' });
  await expect(missing.getByText('Blues licks in F')).toBeVisible();
  await expect(missing.getByRole('button', { name: 'Add sheet music' })).toHaveCount(1);
  // Only the card that lacks something says so
  const cards = plan.getByRole('group', { name: 'Session items' });
  await expect(cards.getByRole('img')).toHaveCount(1);
  await expect(cards.getByRole('img', { name: 'No sheet music' })).toBeVisible();
  await expect(plan.getByRole('button', { name: 'Start session' })).toBeEnabled();
});

test('add sheet music: a failed upload says why, then it saves and the session shows it', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  setPlan(api);
  api.on('POST /api/upload-sheet-music', { status: 500, body: { error: 'Storage is full' } });
  api.on('POST /api/sheet-music', { body: { success: true } });
  const plan = await openPlan(page);
  const add = async () => {
    const chooser = page.waitForEvent('filechooser');
    await plan.getByRole('button', { name: 'Add sheet music' }).click();
    await (await chooser).setFiles({ name: 'licks.png', mimeType: 'image/png', buffer: PNG });
  };
  await add();
  await expect(plan.getByRole('alert')).toHaveText('Storage is full');
  expect(api.callsTo('POST /api/sheet-music')).toHaveLength(0);

  api.on('POST /api/upload-sheet-music', { body: { url: SHEET } });
  await add();
  await expect(plan.getByRole('list', { name: 'Missing for this session' })).toHaveCount(0);
  expect(api.callsTo('POST /api/sheet-music')[0].body).toEqual({ id: 'licks', url: SHEET });
  await plan.getByRole('button', { name: 'Start session' }).click();
  await expect(page.getByRole('img', { name: 'Sheet music excerpt for Blues licks in F' })).toBeVisible();
});

test('Not needed clears the flag for good', async ({ page, api }) => {
  setPlan(api);
  const plan = await openPlan(page);
  await plan.getByRole('button', { name: 'Not needed' }).click();
  await expect(plan.getByRole('list', { name: 'Missing for this session' })).toHaveCount(0);
  await page.reload();
  await expect(plan.getByRole('heading', { name: 'Blues licks in F' })).toBeVisible();
  await expect(plan.getByRole('list', { name: 'Missing for this session' })).toHaveCount(0);
});
