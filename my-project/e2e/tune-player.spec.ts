// The tune player inside a session: its controls sit together in one panel that stays on screen,
// and the chart and recording sit together above it.

import { test, expect } from './support/test';
import { logEntry, sampleTunes } from './support/fixtures';
import type { Page } from '@playwright/test';
import type { MockApi } from './support/mockApi';

const tune = sampleTunes().find(t => t.id === 'airegin')!;
const bars = Array.from({ length: tune.chordChanges.length * 2 }, (_, i) => 10 + i * 2);
const timings = {
  beatsPerBar: 4,
  bars,
  end: 10 + bars.length * 2,
  chords: bars.map((_, i) => tune.chordChanges[i % tune.chordChanges.length]),
  sections: [{ name: 'Head', bar: 0 }, { name: 'Solo', bar: tune.chordChanges.length }],
};

async function openTune(page: Page, api: MockApi) {
  await page.route('https://www.youtube.com/iframe_api', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        window.YT = { Player: class {
          constructor(el, opts) { window.__yt = this; this.time = 0; this.state = -1; this.rate = 1; setTimeout(() => opts.events.onReady(), 0); }
          playVideo() { this.state = 1; } pauseVideo() { this.state = 2; }
          seekTo(t) { this.time = t; } setPlaybackRate(r) { this.rate = r; }
          getCurrentTime() { return this.time; } getPlayerState() { return this.state; } getDuration() { return 300; }
          destroy() {}
        } };
        window.onYouTubeIframeAPIReady();`,
    })
  );
  for (const r of tune.recordings) api.on(`GET /api/tunes/timings/${r.youtubeId}`, { body: timings });
  const entry = logEntry('item-tune', tune.title, { tune: tune.id });
  api.log = [entry];
  api.on('GET /api/generate-brief', {
    body: {
      items: [{ notionId: entry.id, topic: tune.title, minutes: 6, why: 'Today', isTechnique: false, part: 'new' }],
      totalMinutes: 6, weakestTopic: '', youtube: null, log: [entry], repeatWarning: false, coach: null, goalCheck: [],
    },
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  return page.getByRole('region', { name: 'Player controls' });
}
const yt = (page: Page) =>
  page.evaluate(() => {
    const { time, state, rate } = (window as unknown as { __yt: { time: number; state: number; rate: number } }).__yt;
    return { time, state, rate };
  });

test('the loop, play, speed and scoring work from one panel', async ({ page, api }) => {
  const controls = await openTune(page, api);
  await controls.getByRole('button', { name: 'Play loop' }).click();
  await expect.poll(() => yt(page)).toEqual({ time: 10, state: 1, rate: 1 });
  await controls.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(async () => (await yt(page)).state).toBe(2);
  await controls.getByRole('button', { name: '0.5×', exact: true }).click();
  await expect.poll(async () => (await yt(page)).rate).toBe(0.5);

  // Another part of the form: the chart and the playhead follow
  await controls.getByRole('button', { name: 'B', exact: true }).click();
  const reference = page.getByRole('region', { name: 'Chart and recording' });
  await expect(reference.getByRole('button', { name: /^9/ })).toBeVisible();
  await expect(reference.getByRole('button', { name: /^1 / })).toHaveCount(0);

  // Two bars picked on the chart, and back to the whole part
  await reference.getByRole('button', { name: /^9/ }).click();
  await controls.getByRole('button', { name: 'Whole part' }).click();
  await expect(controls.getByRole('button', { name: 'Whole part' })).toHaveCount(0);

  await page.getByRole('button', { name: /^Step \d+ of 10$/ }).click();
  await page.getByRole('button', { name: /^Step 5 of 10: Guide tones/ }).click();
  await expect(controls.getByRole('button', { name: /^Score me at \d+/ })).toBeVisible();
});

test('the video can be made larger, and stays that way', async ({ page, api }) => {
  await openTune(page, api);
  const larger = page.getByRole('button', { name: 'Larger video' });
  await larger.click();
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
});

test('nothing covers the controls or runs off the side @mobile', async ({ page, api }) => {
  const controls = await openTune(page, api);
  const play = controls.getByRole('button', { name: 'Play loop' });
  const tablet = (page.viewportSize()?.width ?? 0) >= 768;
  // On a tablet or laptop they're on screen from the start; on a phone, one scroll away
  if (!tablet) await play.scrollIntoViewIfNeeded();
  await play.click({ trial: true });
  if (tablet) {
    const bar = (await page.getByRole('region', { name: 'Practice controls' }).boundingBox())!;
    const box = (await controls.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(bar.y);
    const coach = (await page.getByRole('button', { name: 'Coach', exact: true }).boundingBox())!;
    expect(coach.y).toBeGreaterThanOrEqual(box.y + box.height);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
