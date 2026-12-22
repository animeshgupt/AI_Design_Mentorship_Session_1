// The tune player inside a session: the video and its controls on the left, the step and the chart on
// the right. On a phone they stack.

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
  return page.getByRole('region', { name: 'Player', exact: true });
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
  const reference = page.getByRole('region', { name: 'Chart', exact: true });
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
  const width = async () => (await page.getByRole('region', { name: 'Video', exact: true }).boundingBox())!.width;
  const small = await width();
  await larger.click();
  expect(await width()).toBeGreaterThan(small * 1.2);
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
});

test('the video and its controls are left of the step and chart, and nothing covers them @mobile', async ({ page, api }) => {
  const controls = await openTune(page, api);
  const play = controls.getByRole('button', { name: 'Play loop' });
  const chart = (await page.getByRole('region', { name: 'Chart', exact: true }).boundingBox())!;
  const video = (await page.getByRole('region', { name: 'Video', exact: true }).boundingBox())!;
  const box = (await controls.boundingBox())!;
  if ((page.viewportSize()?.width ?? 0) >= 768) {
    const step = (await page.getByRole('region', { name: "Today's step" }).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(video.y + video.height);
    expect(Math.abs(video.x - box.x)).toBeLessThan(2);
    expect(chart.x).toBeGreaterThanOrEqual(box.x + box.width);
    expect(Math.abs(step.x - chart.x)).toBeLessThan(2);
    await expect(play).toBeInViewport({ ratio: 1 }); // without scrolling
  } else {
    expect(box.y).toBeGreaterThanOrEqual(video.y + video.height);
    expect(chart.y).toBeGreaterThanOrEqual(box.y + box.height);
    await play.scrollIntoViewIfNeeded();
  }
  // The controls line up: one height, and no label spills out of its button
  const odd = await controls.locator('button:visible, select:visible').evaluateAll(els => {
    const outer = els.filter(e => !e.closest('[aria-label="Speed"]'));
    const h = Math.round(outer[0].getBoundingClientRect().height);
    return [
      ...outer.filter(e => Math.abs(e.getBoundingClientRect().height - h) > 1),
      ...els.filter(e => e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1),
    ].map(e => e.textContent);
  });
  expect(odd).toEqual([]);
  await play.click({ trial: true });
  await controls.getByRole('button', { name: 'B', exact: true }).click({ trial: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});
