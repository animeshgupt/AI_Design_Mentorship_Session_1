import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestItems } from '../src/lib/lastSession';

const row = (topic: string, minutesPracticed: number) => ({ topic, minutesPracticed });

test('Last session lists only the latest five items', () => {
  const rows = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map(t => row(t, 1));
  assert.deepEqual(latestItems(rows).map(r => r.topic), ['g', 'f', 'e', 'd', 'c']);
});

test('an item played in several keys is listed once, with its minutes added up', () => {
  const rows = [row('Fun', 1), row('12 keys', 1), row('12 keys', 2), row('12 keys', 1), row('Long tones', 3)];
  assert.deepEqual(latestItems(rows), [row('Fun', 1), row('12 keys', 4), row('Long tones', 3)]);
});
