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

// A page of staves, as tall as a printed one
const sheetPage = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100"><rect width="800" height="1100" fill="white"/>${Array.from(
    { length: 45 },
    (_, i) => `<path stroke="black" d="M40 ${80 + Math.floor(i / 5) * 110 + (i % 5) * 11}h720"/>`
  ).join('')}</svg>`
)}`;

async function openTune(page: Page, api: MockApi, sheetMusicUrl = '') {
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
  const entry = logEntry('item-tune', tune.title, { tune: tune.id, sheetMusicUrl });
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
const moreOptions = (page: Page) => page.getByRole('button', { name: 'More options' }).click();
const yt = (page: Page) =>
  page.evaluate(() => {
    const { time, state, rate } = (window as unknown as { __yt: { time: number; state: number; rate: number } }).__yt;
    return { time, state, rate };
  });

test('the loop, play, speed and scoring work from one panel', async ({ page, api }) => {
  const controls = await openTune(page, api);
  await controls.getByRole('button', { name: 'Play bars 1–8' }).click();
  await expect.poll(() => yt(page)).toEqual({ time: 10, state: 1, rate: 1 });
  await controls.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(async () => (await yt(page)).state).toBe(2);
  await controls.getByRole('button', { name: '0.5×', exact: true }).click();
  await expect.poll(async () => (await yt(page)).rate).toBe(0.5);

  // Another part of the form, from More options: the task, the chart and the playhead follow
  await expect(controls.getByRole('button', { name: 'B', exact: true })).toHaveCount(0);
  await moreOptions(page);
  await controls.getByRole('button', { name: 'B', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sing bars 9–' })).toBeVisible();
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

test('one main button and one task: the other controls wait behind More options @mobile', async ({ page, api }) => {
  const controls = await openTune(page, api);
  const step = page.getByRole('region', { name: "Today's step" });
  await expect(step.getByRole('heading', { name: 'Sing bars 1–8' })).toBeVisible();
  await expect(step.getByText('Listen to bars 1–8 twice, horn down.')).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Play bars 1–8' })).toBeEnabled();
  expect(await controls.locator('button:visible, select:visible').allTextContents()).toEqual(['Play bars 1–8', '0.5×', '0.75×', '1×', 'More options']);
  await moreOptions(page);
  await expect(controls.getByLabel('Which chorus of the recording')).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Call & response' })).toHaveAttribute('aria-pressed', 'false');
  await moreOptions(page);
  await expect(controls.getByRole('button', { name: 'Call & response' })).toHaveCount(0);
});

test('the recording plays the whole part without stopping, then starts again', async ({ page, api }) => {
  const controls = await openTune(page, api);
  await controls.getByRole('button', { name: 'Play bars 1–8' }).click();
  await page.evaluate(() => {
    const w = window as unknown as { __yt: { time: number; pauseVideo(): void; seekTo(t: number): void }; stops: number; jumps: number[] };
    w.stops = 0;
    w.jumps = [];
    w.__yt.pauseVideo = () => void w.stops++;
    // Like the real player: the old time for a moment after a jump
    w.__yt.seekTo = t => {
      w.jumps.push(t);
      setTimeout(() => (w.__yt.time = t), 400);
    };
  });
  const playTo = (t: number) => page.evaluate(time => ((window as unknown as { __yt: { time: number } }).__yt.time = time), t);
  for (const t of [14, 18, 22, 25.5]) {
    await playTo(t);
    await page.waitForTimeout(200);
  }
  await playTo(26);
  await expect.poll(async () => (await yt(page)).time).toBe(10);
  expect(await page.evaluate(() => { const w = window as unknown as { stops: number; jumps: number[] }; return [w.stops, w.jumps]; })).toEqual([0, [10]]);
  expect((await yt(page)).state).toBe(1);
});

test('a step is guided: one short task at a time, with its bars and speed set @mobile', async ({ page, api }) => {
  const controls = await openTune(page, api);
  const step = page.getByRole('region', { name: "Today's step" });
  const next = step.getByRole('button', { name: 'Next', exact: true });
  await expect(step.getByText('Listen to bars 1–8 twice, horn down.')).toBeVisible();
  await expect(step.getByRole('button', { name: 'Mark step done' })).toHaveCount(0);
  await controls.getByRole('button', { name: 'Play bars 1–8' }).click();
  await page.evaluate(() => ((window as unknown as { __yt: { time: number } }).__yt.time = 13));

  // The next stage waits for you, then plays its own bars from the top
  await next.click();
  await expect(step.getByText('Sing bars 1–4 with the recording, 3 times.')).toBeVisible();
  expect((await yt(page)).state).toBe(2);
  await controls.getByRole('button', { name: 'Play bars 1–4' }).click();
  expect(await yt(page)).toMatchObject({ time: 10, state: 1 });
  await page.evaluate(() => ((window as unknown as { __yt: { time: number } }).__yt.time = 18));
  await expect.poll(async () => (await yt(page)).time).toBe(10);

  await next.click();
  await expect(controls.getByRole('button', { name: 'Play bars 5–8' })).toBeVisible();
  await step.getByRole('button', { name: 'Go back' }).click();
  await expect(controls.getByRole('button', { name: 'Play bars 1–4' })).toBeVisible();
  await next.click();
  await next.click();
  await expect(step.getByText('Sing bars 1–8 all the way through.')).toBeVisible();
  await expect(next).toHaveCount(0);
  await expect(step.getByRole('button', { name: 'Mark step done' })).toBeVisible();

  // Melody by ear slows down where you look for the notes, and the next step is back at full speed
  await step.getByRole('button', { name: /^Step \d+ of 10$/ }).click();
  await step.getByRole('button', { name: /^Step 3 of 10/ }).click();
  await next.click();
  await next.click();
  await expect(step.getByText('Find bars 1–4 on your horn, at half speed.')).toBeVisible();
  await expect.poll(async () => (await yt(page)).rate).toBe(0.5);
  await step.getByRole('button', { name: /^Step \d+ of 10$/ }).click();
  await step.getByRole('button', { name: /^Step 4 of 10/ }).click();
  await expect.poll(async () => (await yt(page)).rate).toBe(1);
  await expect(step.getByRole('button', { name: 'Mark step done' })).toBeVisible();
});

test('call and response, when you turn it on, leaves room after every phrase, the last one too', async ({ page, api }) => {
  const controls = await openTune(page, api);
  await moreOptions(page);
  await controls.getByRole('button', { name: 'Call & response' }).click();
  await expect(controls.getByRole('status')).toHaveText("Listen first, then it's your turn.");
  const height = (await controls.boundingBox())!.height;
  await controls.getByRole('button', { name: 'Play bars 1–8' }).click();
  await expect(controls.getByRole('status')).toHaveText('Listen…');
  expect((await controls.boundingBox())!.height).toBe(height); // nothing moves when it starts
  const playTo = (t: number) => page.evaluate(time => ((window as unknown as { __yt: { time: number } }).__yt.time = time), t);
  // Two bars are 4 seconds here; the loop is bars 1 to 8, from 10 to 26 seconds
  for (const [end, then] of [[14, 14], [18, 18], [22, 22], [26, 10]]) {
    await playTo(end);
    await expect(controls.getByRole('status')).toHaveText('Your turn: sing it back.');
    expect((await yt(page)).state).toBe(2);
    await expect(controls.getByRole('status')).toHaveText('Listen…');
    expect(await yt(page)).toMatchObject({ time: then, state: 1 });
  }
});

test('the video can be made larger, and stays that way', async ({ page, api }) => {
  await openTune(page, api);
  await moreOptions(page);
  const larger = page.getByRole('button', { name: 'Larger video' });
  const width = async () => (await page.getByRole('region', { name: 'Video', exact: true }).boundingBox())!.width;
  const small = await width();
  await larger.click();
  expect(await width()).toBeGreaterThan(small * 1.2);
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await moreOptions(page);
  await expect(larger).toHaveAttribute('aria-pressed', 'true');
});

test('the video and its controls are left of the step and chart, and nothing covers them @mobile', async ({ page, api }) => {
  const controls = await openTune(page, api);
  const play = controls.getByRole('button', { name: 'Play bars 1–8' });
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
  await moreOptions(page);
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

for (const [name, url] of [['with a sheet', sheetPage], ['written by the app', '']]) {
  test(`switching to Sheet music, ${name}: nothing moves and the recording keeps playing @mobile`, async ({ page, api }) => {
    const controls = await openTune(page, api, url);
    await controls.getByRole('button', { name: 'Play bars 1–8' }).click();
    await page.evaluate(() => ((window as unknown as { __yt: { time: number } }).__yt.time = 12));
    const columns = (page.viewportSize()?.width ?? 0) >= 768;
    const boxes = async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      const always = [page.getByRole('heading', { name: tune.title }), page.getByRole('tablist')];
      const beside = [page.getByRole('region', { name: "Today's step" }), page.getByRole('region', { name: 'Video', exact: true }), controls];
      return Promise.all([...always, ...(columns ? beside : [])].map(l => l.boundingBox()));
    };
    const before = await boxes();
    const chart = (await page.getByRole('region', { name: 'Chart', exact: true }).boundingBox())!;

    await page.getByRole('tab', { name: 'Sheet music' }).click();
    const sheet = page.getByRole('region', { name: 'Sheet music' });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('region', { name: 'Chart', exact: true })).toHaveCount(0);
    expect(await boxes()).toEqual(before);
    const box = (await sheet.boundingBox())!;
    if (columns) expect([box.x, box.y, box.width]).toEqual([chart.x, chart.y, chart.width]);
    else expect(box.y - (before[1]!.y + before[1]!.height)).toBeLessThan(40); // right under the tabs
    expect(await yt(page)).toMatchObject({ time: 12, state: 1 });

    if (url) {
      await sheet.getByRole('button', { name: 'Enlarge the sheet music' }).click();
      const large = page.getByRole('dialog').getByRole('img');
      await expect(large).toBeVisible();
      expect((await large.boundingBox())!.width).toBeGreaterThan((page.viewportSize()?.width ?? 0) * 0.8);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } else {
      // The app writes one: the bar that's playing is marked, and your own page can replace it
      await expect(sheet.getByRole('img', { name: `Guide-tone line and chords for ${tune.title} in F major` })).toBeVisible();
      await expect(sheet.locator('[data-current-bar="2"]')).toBeVisible();
      await expect(sheet.locator('svg text', { hasText: 'Dm7' }).first()).toBeVisible();
      await expect(sheet.getByRole('link', { name: 'Buy the melody' })).toHaveAttribute('href', /sheetmusicdirect/);
      await expect(sheet.getByRole('button', { name: 'Use my own' })).toBeVisible();
      await sheet.getByRole('button', { name: 'Enlarge the sheet music' }).click();
      const large = page.getByRole('dialog').getByRole('img', { name: /^Guide-tone line/ });
      await expect(large.locator('svg text', { hasText: 'Dm7' }).first()).toBeVisible();
      expect((await large.boundingBox())!.width).toBeGreaterThan((page.viewportSize()?.width ?? 0) * 0.8);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }

    await page.getByRole('tab', { name: 'Play along' }).click();
    await expect(page.getByRole('region', { name: 'Chart', exact: true })).toBeVisible();
    expect(await boxes()).toEqual(before);
    expect(await yt(page)).toMatchObject({ time: 12, state: 1 });
  });
}

/** An audio file that plays the recording's chords, 3 seconds later than the video does. */
function recordingFile(chords: string[]) {
  const rate = 8000;
  const data = Buffer.alloc(44 + (timings.end + 5) * rate * 2);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(data.length - 44, 40);
  const ROOTS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let tones: number[] = [];
  bars.forEach((start, i) => {
    const names = (chords[i] ?? '').split(' ').filter(c => /^[A-G]/.test(c));
    for (let n = 0; n < 2 * rate; n++) {
      const name = names[Math.floor((n / (2 * rate)) * names.length)];
      if (name) {
        const root = ROOTS[name[0]] + (name[1] === 'b' ? -1 : name[1] === '#' ? 1 : 0);
        tones = [0, /min|dim/.test(name) ? 3 : 4, 7].map(x => 261.63 * 2 ** ((root + x) / 12));
      }
      const at = (start + 3) * rate + n;
      data.writeInt16LE(Math.round(tones.reduce((s, hz) => s + Math.sin((2 * Math.PI * hz * at) / rate), 0) * 5000), 44 + at * 2);
    }
  });
  return { name: 'airegin.wav', mimeType: 'audio/wav', buffer: data };
}

test('the melody is written out from your own file, and its notes can be fixed', async ({ page, api }) => {
  api.on('GET /api/tunes/transcribe', { body: { available: true } });
  // The transcriber gets the chorus with a bar and a half second in front: bar 1 is at 2.5 s.
  // F Ab C Eb (concert) in quarters, then Db held through bar 2
  const heard = [65, 68, 72, 75].map((midi, i) => ({ start: 2.5 + i / 2, end: 2.95 + i / 2, midi }));
  api.on('POST /api/tunes/transcribe', { body: { notes: [...heard, { start: 4.5, end: 6.4, midi: 73 }] } });
  await openTune(page, api);
  await page.getByRole('tab', { name: 'Sheet music' }).click();
  const sheet = page.getByRole('region', { name: 'Sheet music' });
  const file = sheet.getByLabel('Your audio file of this recording');

  // Another recording: says so, and keeps the sheet there was
  await file.setInputFiles(recordingFile(timings.chords.map(() => 'F#:maj')));
  await expect(sheet.getByRole('alert')).toHaveText(/doesn't sound like the recording/);
  expect(api.callsTo('POST /api/tunes/transcribe')).toHaveLength(0);
  await expect(sheet.getByRole('heading', { name: /^Guide-tone line/ })).toBeVisible();

  await file.setInputFiles(recordingFile(timings.chords));
  await expect(sheet.getByRole('heading', { name: /^Melody.*from your recording/ })).toBeVisible();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Enlarge the sheet music' })).toBeVisible();

  // Alto reads concert F as D
  await sheet.getByRole('button', { name: 'Fix notes' }).click();
  const bar = (n: number) => sheet.getByRole('button', { name: new RegExp(`, bar ${n}$`) });
  await expect(bar(1)).toHaveCount(4);
  await expect(bar(2)).toHaveCount(1);
  const up = sheet.getByRole('button', { name: 'Half step up' });
  await expect(up).toBeDisabled();
  await sheet.getByRole('button', { name: 'D, bar 1' }).click();
  await up.click();
  await up.click();
  await expect(sheet.getByRole('button', { name: 'E, bar 1' })).toHaveAttribute('aria-pressed', 'true');
  await sheet.getByRole('button', { name: 'Remove' }).click();
  await expect(bar(1)).toHaveCount(3);
  for (let i = 0; i < 3; i++) await sheet.getByRole('button', { name: 'Undo' }).click();
  await expect(sheet.getByRole('button', { name: 'D, bar 1' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Undo' })).toBeDisabled();

  // Saved: it's there after a refresh, even without the transcriber, with the last fix
  await sheet.getByRole('button', { name: 'D, bar 1' }).click();
  await up.click();
  await expect.poll(() => (api.melodies[0]?.notes[0] as { midi: number }).midi).toBe(66);
  expect(api.callsTo('PUT /api/tunes/melody').at(-1)!.body).toMatchObject({ tuneId: tune.id, startBar: 0 });
  api.on('GET /api/tunes/transcribe', { body: { available: false } });
  await page.reload();
  await page.getByRole('button', { name: /^Resume/ }).click();
  await page.getByRole('tab', { name: 'Sheet music' }).click();
  await sheet.getByRole('button', { name: 'Fix notes' }).click();
  await expect(sheet.getByRole('button', { name: 'D#, bar 1' }).or(sheet.getByRole('button', { name: 'Eb, bar 1' }))).toBeVisible();

  // A save that fails says so, and goes through on the second try
  api.on('PUT /api/tunes/melody', { status: 500, body: { error: 'no' } });
  await bar(2).click();
  await up.click();
  await expect(sheet.getByRole('alert')).toContainText("Couldn't save the melody.");
  api.off('PUT /api/tunes/melody');
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  expect((api.melodies[0].notes[4] as { midi: number }).midi).toBe(74);

  // Deleted: back to the guide tones
  await sheet.getByRole('button', { name: 'Delete melody' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(api.melodies).toHaveLength(1);
  await sheet.getByRole('button', { name: 'Delete melody' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(sheet.getByRole('heading', { name: /^Guide-tone line/ })).toBeVisible();
  expect(api.melodies).toHaveLength(0);
});

test('saved melodies that do not load say so, and are not written over', async ({ page, api }) => {
  api.on('GET /api/tunes/transcribe', { body: { available: true } });
  api.on('GET /api/tunes/melody', { status: 500, body: { error: 'no' } });
  await openTune(page, api);
  await page.getByRole('tab', { name: 'Sheet music' }).click();
  const sheet = page.getByRole('region', { name: 'Sheet music' });
  await expect(sheet.getByRole('alert')).toContainText("Couldn't load your saved melodies.");
  await expect(sheet.getByRole('button', { name: 'Write out the melody' })).toHaveCount(0);
  api.off('GET /api/tunes/melody');
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(sheet.getByRole('button', { name: 'Write out the melody' })).toBeVisible();
});

test('a transcriber that is not running says so', async ({ page, api }) => {
  api.on('GET /api/tunes/transcribe', { body: { available: true } });
  api.on('POST /api/tunes/transcribe', { status: 502, body: { error: "The transcriber isn't running" } });
  await openTune(page, api);
  await page.getByRole('tab', { name: 'Sheet music' }).click();
  const sheet = page.getByRole('region', { name: 'Sheet music' });
  await sheet.getByLabel('Your audio file of this recording').setInputFiles(recordingFile(timings.chords));
  await expect(sheet.getByRole('alert')).toHaveText("The transcriber isn't running");
  await expect(sheet.getByRole('button', { name: 'Write out the melody' })).toBeEnabled();
});
