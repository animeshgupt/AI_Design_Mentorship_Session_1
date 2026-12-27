// Flow 3d: the tuner on warm-ups. It names the written note you hold and shows how flat or sharp it is.

import { test, expect } from './support/test';
import { installHorn } from './support/horn';
import { sampleBrief } from './support/fixtures';
import { routine, routineId, warmupLines } from '@/lib/routine';
import type { Page } from '@playwright/test';

/** Holds a concert pitch (fractions are cents) for `length` seconds. */
const hold = (page: Page, midi: number, length: number) =>
  page.evaluate(n => (window as unknown as { horn: (n: unknown[]) => void }).horn([n]), { midi, at: 0, length });

async function startWarmup(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  return page.getByRole('region', { name: 'Tuner' });
}

test('names the written note and says flat, sharp or in tune @mobile', async ({ page }) => {
  await installHorn(page);
  const tuner = await startWarmup(page);
  const dial = tuner.getByRole('meter');
  await tuner.getByRole('button', { name: 'Start tuner' }).click();
  await expect(tuner.getByText('Play a note')).toBeVisible();

  await hold(page, 68.8, 2.5); // concert A, 20 cents low = F# on alto
  await expect(dial).toHaveAttribute('aria-valuetext', /^F#, (19|20|21) cents flat$/);
  await expect(tuner.getByText('Play a note')).toBeVisible();
  await hold(page, 64.15, 2.5);
  await expect(dial).toHaveAttribute('aria-valuetext', /^C#, 1[456] cents sharp$/);
  await expect(tuner.getByText('Play a note')).toBeVisible();
  await hold(page, 57, 2.5);
  await expect(dial).toHaveAttribute('aria-valuetext', 'F#, In tune');

  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (page.viewportSize()!.width >= 640) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);

  // It starts by itself next time, and stops when told to
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await expect(tuner.getByText('Play a note')).toBeVisible();
  await tuner.getByRole('button', { name: 'Stop tuner' }).click();
  await expect(tuner.getByRole('button', { name: 'Start tuner' })).toBeVisible();
});

test('only on warm-ups, and it says when the mic is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('denied'));
  });
  const tuner = await startWarmup(page);
  await tuner.getByRole('button', { name: 'Start tuner' }).click();
  await expect(tuner.getByText('The mic is blocked for this site.')).toBeVisible();
  await page.getByRole('button', { name: /^Done/ }).click();
  await page.getByRole('button', { name: 'Skip this item' }).click();
  await expect(page.getByRole('heading', { level: 2, name: /scales/ })).toBeVisible();
  await expect(tuner).toHaveCount(0);
});

test('every warm-up has it, beside its notes and on one screen @mobile', async ({ page, api }) => {
  const items = routine.warmup.pool.map(ex => ({ notionId: routineId(ex.id), topic: ex.name, minutes: 5, why: ex.description, isTechnique: false, part: 'warmup' as const }));
  api.on('GET /api/generate-brief', { body: { ...sampleBrief([]), items } });
  const tuner = await startWarmup(page);
  for (const [i, item] of items.entries()) {
    await expect(page.getByRole('heading', { level: 2, name: item.topic })).toBeVisible();
    await expect(tuner.getByRole('button', { name: 'Start tuner' })).toBeVisible();
    await expect(page.locator('.vf-stavenote')).toHaveCount(warmupLines(item.notionId)!.flatMap(l => l.notes).length);
    await expect(page.getByRole('button', { name: 'Hear it' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (page.viewportSize()!.width >= 640) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), item.topic).toBeLessThanOrEqual(0);
    if (i === items.length - 1) break;
    await page.getByRole('button', { name: /^Done/ }).click();
    await page.getByRole('button', { name: 'Skip this item' }).click();
  }
});

test('the note in the practice bar: on every item, on one mic, and it stays on @mobile', async ({ page }) => {
  await installHorn(page);
  await page.addInitScript(() => {
    const w = window as unknown as { micsOpened: number };
    w.micsOpened = 0;
    const open = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = c => (w.micsOpened++, open(c));
  });
  const dial = await startWarmup(page);
  const bar = page.getByRole('region', { name: 'Practice controls' });
  const meter = bar.getByRole('meter', { name: 'Flat or sharp' });
  await expect(bar.getByText('Mic off')).toBeVisible();
  await bar.getByRole('button', { name: 'Show my note' }).click();
  await expect(bar.getByText('Play a note')).toBeVisible();
  // The large tuner has the same switch
  await expect(dial.getByText('Play a note')).toBeVisible();

  await hold(page, 68.8, 2.5); // concert A, 20 cents low = F# on alto
  await expect(meter).toHaveAttribute('aria-valuetext', /^F#, (19|20|21) cents flat$/);
  await expect(dial.getByRole('meter')).toHaveAttribute('aria-valuetext', /^F#, (19|20|21) cents flat$/);
  await expect(bar.getByText('F#', { exact: true })).toBeVisible();

  // The next item, which isn't a warm-up: still listening, without asking for the mic again
  await page.getByRole('button', { name: /^Done/ }).click();
  await page.getByRole('button', { name: 'Skip this item' }).click();
  await expect(page.getByText('Item 2 of 3')).toBeVisible();
  await expect(dial).toHaveCount(0);
  await hold(page, 57, 2.5);
  await expect(meter).toHaveAttribute('aria-valuetext', 'F#, In tune');
  expect(await page.evaluate(() => (window as unknown as { micsOpened: number }).micsOpened)).toBeLessThanOrEqual(2); // 2: React mounts twice in development

  await bar.getByRole('button', { name: 'Stop showing my note' }).click();
  await expect(meter).toHaveAttribute('aria-valuetext', 'No note');
});
