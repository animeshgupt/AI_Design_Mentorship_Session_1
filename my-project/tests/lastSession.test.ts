import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestItems } from '../src/lib/lastSession';

const row = (topic: string, minutesPracticed: number, selfRating = 0) => ({ topic, minutesPracticed, selfRating, practicedAt: '2026-12-23' });

test('Last session lists only the latest five items', () => {
  const rows = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map(t => row(t, 1));
  assert.deepEqual(latestItems(rows).map(r => r.topic), ['g', 'f', 'e', 'd', 'c']);
});

test('an item played in several keys is one row: minutes added up, latest rating kept', () => {
  const rows = [row('Fun', 1), row('12 keys', 1), row('12 keys', 2, 4), row('12 keys', 1, 2), row('Long tones', 3)];
  assert.deepEqual(latestItems(rows), [row('Fun', 1), row('12 keys', 4, 4), row('Long tones', 3)]);
  assert.equal(rows[1].minutesPracticed, 1, 'the rows passed in are left alone');
});
