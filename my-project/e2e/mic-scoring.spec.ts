// Flow 3b: scored runs in a session. Play counts you in, the mic listens, and the run is scored:
// teacher's work key by key, and a tune's roots, guide tones and arpeggios over its chart.

import { test, expect } from './support/test';
import { installHorn, playAlong } from './support/horn';
import { logEntry, sampleTunes } from './support/fixtures';
import { assignmentMidi, assignmentNotation } from '@/lib/assignments';
import { chordTargets } from '@/lib/chordRun';
import { chordTools, learningParts } from '@/lib/tuneLadder';

const work = {
  notionId: 'routine:assignment:a1:set',
  topic: '1 b3 5 6 b7 · 2 keys',
  minutes: 6,
  why: 'From your teacher.',
  isTechnique: true,
  routine: true,
  part: 'technique',
  key: 'Eb',
  assignment: { id: 'a1', formula: '1 b3 5 6 b7', shape: 'upDown', howTo: [], keys: ['Eb', 'Ab'] },
};
const brief = (item: { topic: string }, log: unknown[] = []) => ({
  body: { items: [item], totalMinutes: 6, weakestTopic: '', youtube: null, log, repeatWarning: false, coach: null, goalCheck: [] },
});

test.beforeEach(async ({ page }) => installHorn(page));

test("teacher's work: a clean run, then a miss, are scored by the mic", async ({ page, api }) => {
  api.on('GET /api/generate-brief', brief(work));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  const coach = page.getByRole('region', { name: 'Play and score' });
  const play = coach.getByRole('button', { name: 'Score me' });
  await expect(play).toBeVisible();

  const midi = assignmentMidi(assignmentNotation('1 b3 5 6 b7', 'Eb', 'upDown')!);
  const line = midi.map((m, i) => ({ midi: m, beat: i / 2, beats: 0.5 }));
  await playAlong(play, 60, line);
  await expect(coach.getByText('Listening…')).toBeVisible();
  await expect(coach.getByText('9 of 9 notes · tempo held · clean')).toBeVisible({ timeout: 15_000 });
  await expect(coach.getByText('One more clean run steps up')).toBeVisible();
  await expect(coach.getByText(/New best/)).toHaveCount(0); // a first run has nothing to beat
  expect(api.callsTo('POST /api/patterns/progress').map(c => c.body)).toMatchObject([
    { itemId: 'a1', pattern: 'assignment', writtenKey: 'C', bestBpm: 60, reachedTarget: false },
  ]);

  // Half the line wrong: a miss steps the tempo down
  await playAlong(play, 60, line.map((n, i) => (i < 4 ? n : { ...n, midi: n.midi + 1 })));
  await expect(coach.getByText(/counted as a miss/)).toBeVisible({ timeout: 15_000 });
  await expect(coach.getByText('56', { exact: true })).toBeVisible();

  // The next key starts at its own tempo, with no score
  await page.getByRole('button', { name: 'Next key' }).click();
  await expect(coach.getByText('60', { exact: true })).toBeVisible();
  await expect(coach.getByText(/of 9 notes/)).toHaveCount(0);
});

test("teacher's work: a key clean once before is done after a clean run today; a failed save stays on the device", async ({ page, api }) => {
  api.on('GET /api/generate-brief', brief(work));
  const row = { itemId: 'a1', pattern: 'assignment', writtenKey: 'C', bestBpm: 108, reachedTarget: false, updatedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() };
  api.on('GET /api/patterns/progress', { body: { configured: true, rows: [row] } });
  api.on('POST /api/patterns/progress', { status: 500, body: { error: 'down' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  const coach = page.getByRole('region', { name: 'Play and score' });
  await expect(coach.getByText('almost: clean again another day')).toBeVisible();
  await coach.getByRole('button', { name: 'Mark it yourself' }).click();
  await expect(coach.getByText('100', { exact: true }).first()).toBeVisible();
  await coach.getByRole('button', { name: 'Clean' }).click();
  await expect(coach.getByText('· done')).toBeVisible();
  await expect(coach.getByText('saved on this device')).toBeVisible();
});

test("teacher's work without a mic: says so, and you can mark it yourself", async ({ page, api }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error('denied'));
  });
  api.on('GET /api/generate-brief', brief(work));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  const coach = page.getByRole('region', { name: 'Play and score' });
  await coach.getByRole('button', { name: 'Score me' }).click();
  await expect(coach.getByText('The mic is blocked for this site.')).toBeVisible();
  await coach.getByRole('button', { name: 'Stop' }).click();
  await coach.getByRole('button', { name: 'Clean' }).click();
  await expect(coach.getByText('One more clean run steps up')).toBeVisible();
});

test('pattern coach: one tempo with the metronome, one place to read the notes, and it fits the screen @mobile', async ({ page, api }) => {
  const topic = 'G minor II–V–I – Autumn Leaves';
  const entry = logEntry('p1', topic, { concepts: ['ii-v-i-minor'], pattern: 'chord-tones', source: 'Coach', forTune: 'autumn-leaves' });
  api.log = [entry];
  api.on('GET /api/generate-brief', brief({ notionId: 'p1', topic, minutes: 6, why: 'Runs through Autumn Leaves. Today: new keys C, G.', variation: 'Arpeggiate each chord in C, slowly.', isTechnique: true, part: 'technique' } as { topic: string }, [entry]));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  // The title is in the player's key: concert G minor, Bill Evans's key, is E minor on alto
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/^Minor .*ii.*V.*i.* in E minor$/);
  await expect(page.getByText('Autumn Leaves', { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: "Today's keys" }).getByRole('button').first()).toHaveText('E'); // the tune's key first
  // Keys the plan's words named before are left out: the coach shows today's, live
  await expect(page.getByText('Runs through Autumn Leaves.')).toHaveCount(0); // the why is behind the info button
  await page.getByRole('button', { name: 'About this drill' }).click();
  await expect(page.getByText('Runs through Autumn Leaves.', { exact: true })).toBeVisible();
  await expect(page.getByText('0 of 12 keys learned')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Arpeggiate each chord, slowly.')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0); // no Notation or Sheet music beside it
  const coach = page.getByRole('region', { name: 'Pattern coach' });
  const metronome = page.getByRole('region', { name: 'Practice controls' });
  await expect(coach.getByText('60', { exact: true })).toBeVisible();
  await expect(metronome.getByText('60 BPM')).toBeVisible();
  await metronome.getByRole('button', { name: 'Increase tempo' }).click();
  await expect(coach.getByText('64', { exact: true })).toBeVisible();
  await expect(coach.getByRole('button', { name: 'Clean' })).toHaveCount(0);
  await coach.getByRole('button', { name: 'Mark it yourself' }).click();
  await expect(coach.getByRole('button', { name: 'Clean' })).toBeFocused();
  await coach.getByRole('button', { name: 'Missed' }).click();
  await expect(metronome.getByText('60 BPM')).toBeVisible();
  for (const name of ['Score me', 'Hear it', 'Clean']) await coach.getByRole('button', { name }).click({ trial: true });
  const { width } = page.viewportSize()!;
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (width >= 640) expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  // Two columns from tablet size: the controls left of the notes, the keys right above them; the stems in the text colour
  const notes = (await coach.locator('svg:has(.vf-stave)').boundingBox())!;
  for (const name of ['Score me', 'Hear it', 'Loop', 'Clean', 'Missed']) {
    const b = (await coach.getByRole('button', { name }).boundingBox())!;
    if (width >= 640) expect(b.x + b.width, name).toBeLessThan(notes.x - 8);
  }
  const next = (await coach.getByRole('button', { name: 'Next key: C' }).boundingBox())!;
  expect(next.y + next.height).toBeLessThanOrEqual(notes.y);
  expect(notes.y - next.y - next.height).toBeLessThan(40);
  if (width >= 640) expect(next.x).toBeGreaterThanOrEqual(notes.x - 24);
  expect(await coach.locator('.vf-stem path').first().evaluate(el => getComputedStyle(el).stroke === getComputedStyle(document.body).color)).toBe(true);
  // The title follows the key you're on
  await coach.getByRole('button', { name: 'Next key: C' }).click();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(/ in C minor$/);
  // On a laptop the Coach panel narrows the page: the notes are drawn again to fit
  if (width < 1024) return;
  await page.getByRole('button', { name: 'Coach', exact: true }).click();
  const staff = coach.locator('svg:has(.vf-stave)').locator('..');
  await expect.poll(() => staff.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
});

test('a tune: the roots are scored over the chart, and a clean run counts on the tempo ladder', async ({ page, api }) => {
  const tune = sampleTunes().find(t => t.chordChanges.length)!;
  const entry = logEntry('item-tune', tune.title, { tune: tune.id });
  api.log = [entry];
  // No bar timings: the catalog's chart, at the tune's usual tempo
  for (const r of tune.recordings) api.on(`GET /api/tunes/timings/${r.youtubeId}`, { status: 404, body: { error: 'none' } });
  api.on('GET /api/generate-brief', brief({ notionId: entry.id, topic: tune.title, minutes: 6, why: 'Today', isTechnique: false, part: 'new' } as { topic: string }, [entry]));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start session' }).click();
  await page.getByRole('button', { name: /^Step \d+ of 10$/ }).click();
  await page.getByRole('button', { name: /^Step 4 of 10: Roots/ }).click();

  const play = page.getByRole('button', { name: /^Score me at \d+ with the click/ });
  const bpm = Number(/\d+/.exec((await play.textContent())!)![0]);
  const perBar = Number(tune.timeSignature?.split('/')[0]) || 4;
  const part = learningParts(tune.chordChanges)[0];
  const raw = tune.chordChanges.slice(part.startBar - 1, part.endBar);
  const names = raw.map(b => b.split(/\s+/).filter(c => c && c !== '%'));
  const flat = chordTools(names.flat());
  let i = 0;
  const targets = chordTargets(raw.map((r, b) => ({ raw: r, tools: names[b].map(() => flat[i++]) })), 'roots', perBar);
  await playAlong(play, bpm, targets.map(t => ({ midi: 60 + ((t.pcs[0] + 3) % 12), beat: t.start, beats: Math.min(2, t.beats) })), perBar);
  await expect(page.getByText('Listening…')).toBeVisible();
  await expect(page.getByText(/^\d+ of \d+ notes in time · clean$/)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/clean 1 of 2 at 1×/)).toBeVisible();
});
