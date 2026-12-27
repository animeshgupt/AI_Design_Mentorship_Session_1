import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';
import { db, resetAll } from './fakes';
import { dayItems, dayTunes } from '@/lib/dayTunes';
import { tunes } from '@/lib/tunes';
import * as sessionLogRoute from '@/app/api/session-log/route';

const row = (notion_id: string, minutes_practiced: number, practiced_at = '2026-12-22') => ({ notion_id, minutes_practiced, practiced_at });
const items = new Map([
  ['leaves', 'autumn-leaves'],
  ['leaves-251', 'for:autumn-leaves'],
  ['recordame', 'recordame'],
  ['major', 'for:skill:major'],
  ['tones', ''],
]);
const titles = (rows: ReturnType<typeof row>[]) => Object.fromEntries(Object.entries(dayTunes(rows, items, tunes)).map(([d, t]) => [d, t.title]));

test('a day shows the tune with the most minutes, counting the items that prepare it', () => {
  assert.deepEqual(titles([row('recordame', 6), row('leaves', 4), row('routine:key:leaves-251:C', 3)]), { '2026-12-22': 'Autumn Leaves' });
  assert.deepEqual(titles([row('recordame', 8), row('leaves', 4), row('leaves-251', 3)]), { '2026-12-22': 'Recordame' });
});

test('a day without a tune has no entry: skills, warm-ups and unknown items', () => {
  assert.deepEqual(titles([row('major', 9), row('tones', 5), row('routine:long-tones', 3), row('gone', 3)]), {});
  assert.deepEqual(titles([row('routine:recap-tune:autumn-leaves', 2)]), { '2026-12-22': 'Autumn Leaves' });
});

test('a day lists what was played, most minutes first, with an item in several keys as one line', () => {
  const played = (topic: string, minutes_practiced: number, practiced_at = '2026-12-22') => ({ topic, minutes_practiced, practiced_at });
  const rows = [played('Major scales', 3), played('Long tones', 5), played('Major scales', 4), played('Long tones', 9, '2026-11-01')];
  assert.deepEqual(dayItems(rows, '2026-11-21'), {
    '2026-12-22': [{ topic: 'Major scales', minutes: 7 }, { topic: 'Long tones', minutes: 5 }],
  });
});

test('the album cover comes first, then the video thumbnail', () => {
  const { covers } = dayTunes([row('leaves', 1)], items, tunes)['2026-12-22'];
  assert.match(covers[0], /coverartarchive\.org/);
  assert.match(covers[1], /i\.ytimg\.com/);
});

test('a deleted item keeps its sticker', async () => {
  resetAll();
  db.practice_items!.rows.push({ notion_id: 'leaves', topic: 'Autumn Leaves', tune: 'autumn-leaves', archived_at: '2026-12-23T00:00:00Z' });
  const post = (body: unknown) => new NextRequest('http://app.test/api/session-log', { method: 'POST', body: JSON.stringify(body) });
  await sessionLogRoute.POST(post({ practicedAt: '2026-12-22', items: [{ id: 'leaves', topic: 'Autumn Leaves', minutesPracticed: 5, selfRating: 3 }] }));
  const body = await (await sessionLogRoute.GET(new NextRequest('http://test/api/session-log'))).json();
  assert.equal(body.dayTunes['2026-12-22']?.title, 'Autumn Leaves', JSON.stringify(body));
});
