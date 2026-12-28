// FLOWS.md › 8. Tunes and 9. Foundations (Library): browse, search, open.

import type { Page } from '@playwright/test';
import { sampleTunes } from './support/fixtures';
import { test, expect } from './support/test';

test('tunes: search, open a tune, close it with Back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'Library' }).click();
  await page.getByRole('navigation', { name: 'Library' }).getByRole('button', { name: 'Tunes' }).click();
  await page.getByRole('searchbox', { name: 'Search tunes' }).fill('airegin');
  const list = page.getByRole('main').getByRole('list').first();
  await expect(list.getByRole('button')).toHaveCount(1);
  await list.getByRole('button', { name: /^Airegin/ }).click();
  await expect(page).toHaveURL(/tune=/);
  await expect(page.getByRole('main').getByRole('button', { name: 'Set as goal' }).first()).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/tune=/);
});

test('tunes: search is the only way to narrow the list', async ({ page }) => {
  await page.goto('/?view=tunes');
  await expect(page.getByRole('searchbox', { name: 'Search tunes' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Era' })).toHaveCount(0);
});

test('tunes: a search with no match says so', async ({ page }) => {
  await page.goto('/?view=tunes');
  await page.getByRole('searchbox', { name: 'Search tunes' }).fill('zzzz no such tune');
  await expect(page.getByText('No tunes match.')).toBeVisible();
});

test('tunes: when the server list fails, the built-in catalog still shows', async ({ page, api }) => {
  test.info().annotations.push({ type: 'console-errors-expected', description: 'the 500 is logged by the browser' });
  api.on('GET /api/tunes', { status: 500, body: { error: 'disk' } });
  await page.goto('/?view=tunes');
  await expect(page.getByRole('button', { name: /^Autumn Leaves/ })).toBeVisible();
});

test('tunes: a link to a tune opens it directly', async ({ page }) => {
  await page.goto('/?view=tunes&tune=airegin');
  await expect(page.getByText('36-bar form').first()).toBeVisible();
});

// iPad landscape width: the narrowest screen with the detail beside the grid
test('tunes: the open tune stays in view while the grid scrolls', async ({ page, api }) => {
  api.on('GET /api/tunes', { body: { tunes: sampleTunes(60) } }); // enough rows to scroll
  await page.setViewportSize({ width: 1194, height: 834 });
  await page.goto('/?view=tunes&tune=airegin');
  const detail = page.getByRole('complementary', { name: 'Tune details' });
  await expect(detail).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1500));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(detail.getByText('36-bar form')).toBeInViewport({ ratio: 1 });
  await expect(detail.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  // The whole card fits on the screen, clear of the top bar, and its last section can be reached
  const card = (await detail.boundingBox())!;
  const bar = (await page.locator('header').first().boundingBox())!;
  expect(card.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(card.y + card.height).toBeLessThanOrEqual(834);
  await detail.getByRole('link').last().scrollIntoViewIfNeeded();
  await expect(detail.getByRole('link').last()).toBeInViewport();
});

// A stand-in for YouTube's player script. window.__yt lists the players made; setting `time` moves
// the playhead, and a video id in `blocked` refuses to play here (error 150), as some really do.
async function fakeYouTube(page: Page, blocked: string[] | 'all' = [], { code = 150, autoplay = true } = {}) {
  await page.route('https://www.youtube.com/iframe_api', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `
        const blocked = ${JSON.stringify(blocked)};
        window.__yt = [];
        window.YT = { Player: class {
          constructor(el, opts) {
            this.id = opts.videoId; this.start = opts.playerVars.start; this.time = this.start; this.state = -1;
            window.__yt.push(this);
            const bad = blocked === 'all' || blocked.includes(this.id);
            setTimeout(() => (bad ? opts.events.onError({ data: ${code} }) : opts.events.onReady()), 0);
          }
          playVideo() { this.inClick = !!window.event?.isTrusted; if (${autoplay}) this.state = 1; }
          getPlayerState() { return this.state; }
          getCurrentTime() { return this.time; }
          cueVideoById(v) { if (this.state === 'destroyed') throw new Error('YouTube player used after destroy'); this.time = v.startSeconds; this.state = 5; }
          destroy() { this.state = 'destroyed'; }
        } };
        window.onYouTubeIframeAPIReady();`,
    })
  );
}
type FakePlayer = { id: string; start: number; time: number; state: number | string };
const players = (page: Page) =>
  page.evaluate(() => ((window as unknown as { __yt?: FakePlayer[] }).__yt ?? []).map(({ id, start, state }) => ({ id, start, state })));

const airegin = sampleTunes().find(t => t.id === 'airegin')!;
const coverVideo = airegin.albumArt!.recordingYoutubeId!;
const timings = { bars: [2, 4, 6, 8], sections: [{ name: 'Intro', bar: 0 }, { name: 'Head', bar: 2 }] };

const detailOf = (page: Page) => page.getByRole('complementary', { name: 'Tune details' });

test('tunes: Play below the cover plays a snippet from the melody', async ({ page, api }) => {
  // A cover that loads (outside images are blocked in tests), so its place can be measured
  await page.route(airegin.albumArt!.url, route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"/>' })
  );
  await fakeYouTube(page);
  api.on(`GET /api/tunes/timings/${coverVideo}`, { body: timings });
  await page.goto('/?view=tunes&tune=airegin');
  const play = detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' });
  const cover = (await detailOf(page).getByRole('img').first().boundingBox())!;
  const button = (await play.boundingBox())!;
  expect(button.y).toBeGreaterThanOrEqual(cover.y + cover.height);
  // The video is ready before Play, silent, and the click itself starts it (Safari allows nothing later)
  await expect.poll(() => players(page)).toEqual([{ id: coverVideo, start: 5, state: -1 }]);
  await play.click();
  await expect.poll(() => players(page)).toEqual([{ id: coverVideo, start: 5, state: 1 }]);
  expect(await page.evaluate(() => (window as unknown as { __yt: { inClick: boolean }[] }).__yt[0].inClick)).toBe(true);
  // Stop takes Play's place, without moving
  await expect(play).toBeHidden();
  expect((await detailOf(page).getByRole('button', { name: 'Stop' }).boundingBox())!.y).toBeCloseTo(button.y, 0);
  // 30 seconds in, the snippet is over and the cover is back
  await page.evaluate(() => ((window as unknown as { __yt: FakePlayer[] }).__yt[0].time = 35));
  await expect(play).toBeVisible();
  // The same video is ready again
  await expect.poll(() => players(page)).toEqual([{ id: coverVideo, start: 5, state: 5 }]);
  await play.click();
  await expect.poll(() => players(page)).toEqual([{ id: coverVideo, start: 5, state: 1 }]);
  await expect(page.getByRole('button', { name: 'Open player' })).toHaveCount(0);
});

test('tunes: opening another tune while a snippet plays stops it', async ({ page }) => {
  await fakeYouTube(page);
  await page.goto('/?view=tunes&tune=airegin');
  await detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' }).click();
  await expect.poll(async () => (await players(page)).map(p => p.state)).toEqual([1]);
  const other = sampleTunes().find(t => t.id !== 'airegin' && t.recordings.length > 0)!;
  await page.getByRole('button', { name: new RegExp(other.title) }).first().click();
  await expect(detailOf(page).getByRole('button', { name: `Play a snippet of ${other.title}` })).toBeVisible();
  await expect.poll(async () => (await players(page)).map(p => p.state)).toEqual(['destroyed', -1]);
});

test('tunes: play and stop the snippet with the keyboard', async ({ page, api }) => {
  await fakeYouTube(page);
  api.on(`GET /api/tunes/timings/${coverVideo}`, { status: 404, body: {} }); // no timings: from the start
  await page.goto('/?view=tunes&tune=airegin');
  const play = detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' });
  await play.press('Enter');
  await expect.poll(() => players(page)).toEqual([{ id: coverVideo, start: 0, state: 1 }]);
  const stop = detailOf(page).getByRole('button', { name: 'Stop' });
  await expect(stop).toBeFocused();
  await stop.press('Enter');
  await expect(play).toBeFocused();
});

test('tunes: a recording that will not play here is skipped, and says so when none will', async ({ page, api }) => {
  await fakeYouTube(page, 'all');
  for (const r of airegin.recordings) api.on(`GET /api/tunes/timings/${r.youtubeId}`, { body: timings });
  await page.goto('/?view=tunes&tune=airegin');
  const play = detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' });
  await play.click();
  await expect(detailOf(page).getByRole('alert')).toContainText('only play on YouTube');
  // Every recording was tried. Twice, if they had all failed before Play was pressed, because Play starts over
  expect([...new Set((await players(page)).map(p => p.id))].sort()).toEqual(airegin.recordings.map(r => r.youtubeId).sort());
  await expect(play).toBeVisible();
});

test('tunes: when the browser stops the video from starting, it says to press play on it', async ({ page, api }) => {
  await fakeYouTube(page, [], { autoplay: false });
  api.on(`GET /api/tunes/timings/${coverVideo}`, { body: timings });
  await page.goto('/?view=tunes&tune=airegin');
  await detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' }).click();
  const hint = detailOf(page).getByText('Press play on the video');
  await expect(hint).toBeVisible();
  // Pressed on the video: it plays, and still ends by itself
  await page.evaluate(() => ((window as unknown as { __yt: FakePlayer[] }).__yt[0].state = 1));
  await expect(hint).toBeHidden();
  await page.evaluate(() => ((window as unknown as { __yt: FakePlayer[] }).__yt[0].time = 35));
  await expect(detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' })).toBeVisible();
});

test('tunes: any other YouTube error is shown, and the video is not remembered as failed', async ({ page, api }) => {
  await fakeYouTube(page, 'all', { code: 153 });
  for (const r of airegin.recordings) api.on(`GET /api/tunes/timings/${r.youtubeId}`, { body: timings });
  await page.goto('/?view=tunes&tune=airegin');
  await detailOf(page).getByRole('button', { name: 'Play a snippet of Airegin' }).click();
  await expect(detailOf(page).getByRole('alert')).toContainText('error 153');
  expect(await page.evaluate(() => localStorage.getItem('jazz-coach:unplayable-videos'))).toBeNull();
});

test('tunes: a tune with no recordings has no Play', async ({ page, api }) => {
  api.on('GET /api/tunes', { body: { tunes: [{ ...airegin, recordings: [] }] } });
  await page.goto('/?view=tunes&tune=airegin');
  await expect(detailOf(page).getByText('No recordings yet.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Play a snippet/ })).toHaveCount(0);
});

test('@mobile tunes: play and stop a snippet by touch', async ({ page, api, isMobile }) => {
  test.skip(!isMobile, 'touch screens only');
  await fakeYouTube(page);
  api.on(`GET /api/tunes/timings/${coverVideo}`, { body: timings });
  await page.goto('/?view=tunes&tune=airegin');
  const play = page.getByRole('button', { name: 'Play a snippet of Airegin' });
  // Polled: the sheet grows a little as it opens
  await expect.poll(async () => (await play.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await play.tap();
  await expect.poll(async () => (await players(page)).map(p => p.state)).toEqual([1]);
  await page.getByRole('button', { name: 'Stop' }).tap();
  await expect(play).toBeVisible();
});

test('@mobile tunes: covers are large on a phone, with Play on screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'phone layout only');
  await page.route(/coverartarchive|mzstatic|ytimg/, route =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500"/>' })
  );
  const width = page.viewportSize()!.width;
  await page.goto('/?view=tunes');
  const tile = page.getByRole('button', { name: /Airegin/ });
  await expect.poll(async () => (await tile.boundingBox())!.width).toBeGreaterThan(width * 0.42);
  await tile.tap();
  const sheet = page.getByRole('dialog', { name: 'Airegin' });
  await expect.poll(async () => (await sheet.getByRole('img').first().boundingBox())!.width).toBeGreaterThan(width * 0.8);
  await expect(sheet.getByRole('button', { name: 'Play a snippet of Airegin' })).toBeInViewport({ ratio: 1 });
});

test('@mobile foundations: on a phone the concept name is a dropdown', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?view=foundations');
  // The page opens on the concept alone
  const search = page.getByRole('searchbox', { name: 'Search foundations' });
  await expect(page.getByRole('heading', { name: 'Formula' })).toBeVisible();
  await expect(search).toBeHidden();

  const trigger = page.getByRole('button', { name: /^Concept:/ });
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Choose a concept' });
  await expect(menu.getByRole('button', { name: 'Dorian (core)' })).toBeFocused();
  await menu.getByRole('button', { name: 'Chords', exact: true }).click();
  await menu.getByRole('button', { name: /^Major 7/ }).first().click();
  await expect(menu).toBeHidden();
  await expect(trigger).toHaveText(/^Major 7/);

  // It opens again on the concept you're reading; Escape closes it and returns to the dropdown
  await trigger.click();
  await expect(menu.locator('[aria-current]')).toHaveText(/^Major 7/);
  await search.fill('zzzz');
  await expect(menu.getByText('Nothing matches.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('foundations: on a laptop the menu sits beside the concept', async ({ page }) => {
  await page.goto('/?view=foundations');
  await expect(page.getByRole('button', { name: /^Concept:/ })).toBeHidden();
  // Each type is a section that expands and collapses on its own, starting with the open concept's
  const scales = page.getByRole('button', { name: 'Scales', exact: true });
  const chords = page.getByRole('button', { name: 'Chords', exact: true });
  const lydian = page.getByRole('button', { name: 'Lydian', exact: true });
  await expect(scales).toHaveAttribute('aria-expanded', 'true');
  await expect(chords).toHaveAttribute('aria-expanded', 'false');
  await chords.click();
  await expect(page.getByRole('button', { name: /^Major triad/ })).toBeVisible();
  await expect(lydian).toBeVisible();
  await scales.click();
  await expect(lydian).toBeHidden();
  await scales.click();
  await lydian.click();
  await expect(page.locator('[data-slot=card-title]')).toHaveText('Lydian');
  await page.getByRole('searchbox', { name: 'Search foundations' }).fill('zzzz');
  await expect(page.getByText('Nothing matches.')).toBeVisible();
});

test('tunes: every tile shows the artist under the title, and search finds artists', async ({ page }) => {
  await page.goto('/?view=tunes');
  await expect(page.getByRole('button', { name: `Airegin ${airegin.albumArt!.artist}` })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search tunes' }).fill(airegin.albumArt!.artist);
  await expect(page.getByRole('button', { name: `Airegin ${airegin.albumArt!.artist}` })).toBeVisible();
});
