import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latestItems } from '../src/lib/lastSession';

const rows = (...topics: string[]) => topics.map(topic => ({ topic }));

test('Last session lists only the latest five items', () => {
  assert.deepEqual(latestItems(rows('g', 'f', 'e', 'd', 'c', 'b', 'a')), ['g', 'f', 'e', 'd', 'c']);
});

test('an item played in several keys is listed once', () => {
  assert.deepEqual(latestItems(rows('Fun', '12 keys', '12 keys', '12 keys', 'Long tones')), ['Fun', '12 keys', 'Long tones']);
});
