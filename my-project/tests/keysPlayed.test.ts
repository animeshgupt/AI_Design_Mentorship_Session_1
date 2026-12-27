// The keys you practiced: which count, how they're logged, and what the next session makes of them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysPracticed, lastPlayedByKey, playsPerKey, untimed } from '@/lib/keysPlayed';
import { keySetCardId, todayShare } from '@/lib/assignments';
import { patternSession, withoutKeys } from '@/lib/patternCoach';

const times = (seconds: Record<string, number>) => ({ ...untimed(['G', 'Eb', 'C']), seconds });

test('a key counts after 10 seconds; flicking past one does not', () => {
  assert.deepEqual(keysPracticed(times({ G: 60, Eb: 3, C: 10 })), ['G', 'C']);
  assert.deepEqual(keysPracticed(times({ G: 4, Eb: 8 })), ['Eb'], 'none long enough: the longest');
  assert.deepEqual(keysPracticed(times({})), []);
});

test("teacher's work is logged under each practiced key's id, and its title says how many", () => {
  const card = { id: keySetCardId('abc'), topic: '1 b3 5 6 b7 · 12 keys', minutesPracticed: 8, notes: 'ok' };
  assert.deepEqual(playsPerKey(card, ['G', 'Eb']).map(p => [p.id, p.key, p.topic, p.minutesPracticed, p.notes]), [
    ['routine:assignment:abc:G', 'G', '1 b3 5 6 b7 · E, C', 4, 'ok'],
    ['routine:assignment:abc:Eb', 'Eb', '1 b3 5 6 b7 · E, C', 4, undefined],
  ]);
  assert.deepEqual(playsPerKey(card, []), []);
});

test('a drill keeps its id, one play per key, and never adds minutes', () => {
  const drill = { id: 'item-1', topic: 'G aeolian scale', minutesPracticed: 5 };
  assert.deepEqual(playsPerKey(drill, ['G', 'Eb']).map(p => [p.id, p.key, p.minutesPracticed]), [['item-1', 'G', 3], ['item-1', 'Eb', 2]]);
  assert.equal(playsPerKey({ ...drill, minutesPracticed: 1 }, ['G', 'Eb', 'C']).reduce((t, p) => t + p.minutesPracticed, 0), 1);
  assert.deepEqual(playsPerKey(drill, []), [drill], 'no keys known: logged as before');
});

test('the next session starts with the key you skipped', () => {
  const row = (key: string, practiced_at: string, extra = {}) => ({ notion_id: 'item-1', key, pattern: 'straight', practiced_at, ...extra });
  const today = '2026-12-25';
  const keys = (rows: ReturnType<typeof row>[]) =>
    patternSession([], { pattern: 'straight', first: 'G', today, lastPlayed: lastPlayedByKey(rows, 'item-1', 'straight', today) }).newKeys;
  const [first, second] = keys([]);
  assert.equal(first, 'G', "nothing practiced yet: the tune's key");
  assert.deepEqual(keys([row('G', '2026-12-24')]), [second, 'G'], 'skipped the second: it leads');
  assert.deepEqual(keys([row('G', '2026-12-24'), row(second, '2026-12-24')]), ['G', second], 'both practiced: the usual order');
  assert.deepEqual(keys([row('G', today)]), ['G', second], "today's own plays don't reshuffle today");
  assert.deepEqual(keys([row('G', '2026-12-24', { pattern: 'thirds' }), row('G', '2026-12-24', { notion_id: 'other' })]), ['G', second]);
});

test('taking the key out of an instruction leaves a whole sentence', () => {
  assert.equal(withoutKeys('Root to top and back, slow and even, in E'), 'Root to top and back, slow and even');
  assert.equal(withoutKeys('Slow and even, in E minor.'), 'Slow and even.');
  assert.equal(withoutKeys('Straight, in E, slowly'), 'Straight, slowly');
  assert.equal(withoutKeys('Play it in E, then up a step'), 'Play it, then up a step');
  assert.equal(withoutKeys('Picked today. Today: new keys C, G.'), 'Picked today.');
});

test('going round the keys: the ones you skipped lead, two at most, then the longest unplayed', () => {
  const keys = ['Eb', 'Bb', 'Ab', 'G', 'B'];
  const share = (plays: { key: string; day: string }[]) =>
    todayShare({ keys, split: 'all', minutesPerKey: 1, due: '2026-12-31' }, plays, '2026-12-25').keys;
  const played = (ks: string[], day = '2026-12-24') => ks.map(key => ({ key, day }));
  assert.deepEqual(share([]), ['Eb', 'Bb']);
  assert.deepEqual(share(played(['Eb', 'Bb', 'Ab'])), ['G', 'B', 'Eb', 'Bb']);
  assert.deepEqual(share(played(keys)), ['Eb', 'Bb', 'Ab', 'G'], 'all played: the usual order');
  assert.deepEqual(keys, ['Eb', 'Bb', 'Ab', 'G', 'B'], 'the assignment itself is left alone');
});
