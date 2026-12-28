import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionItems } from '../src/lib/lastSession';

const row = (topic: string, minutesPracticed: number) => ({ topic, minutesPracticed });

test('Last session keeps the order of its items, last played first', () => {
  const rows = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map(t => row(t, 1));
  assert.deepEqual(sessionItems(rows).map(r => r.topic), ['g', 'f', 'e', 'd', 'c', 'b', 'a']);
});

test('an item played in several keys is listed once, with its minutes added up', () => {
  const rows = [row('Fun', 1), row('12 keys', 1), row('12 keys', 2), row('12 keys', 1), row('Long tones', 3)];
  assert.deepEqual(sessionItems(rows), [row('Fun', 1), row('12 keys', 4), row('Long tones', 3)]);
});
