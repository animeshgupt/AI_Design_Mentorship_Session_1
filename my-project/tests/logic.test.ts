// The pure rules underneath plans: keys in written pitch, patterns in every key, the ramp,
// two-day rule, recap spacing and the goal rotation. No fakes needed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { library, ladderFor } from '@/lib/library';
import { notePosition, writtenKeyName } from '@/lib/notation';
import {
  CYCLE_4THS,
  keyOrder,
  NEW_KEYS_PER_DAY,
  keyStatus,
  nextRamp,
  patternLine,
  patternSession,
  storedKey,
  tuneKeyOf,
  writtenNames,
  type PatternKeyRow,
} from '@/lib/patternCoach';
import { pickFocusGoal, upcomingFocus, goalLadder, type GoalProgress } from '@/lib/goals';

const KEY_ORDER = keyOrder();

const accidentals = (keys: string[]) => keys.map(k => /^[a-g](#{1,2}|b{1,2})?\//.exec(k)![1] ?? '');

test('L1 · written key names for alto: readable, never more than 6 sharps or flats', () => {
  const expected: Record<string, string> = { C: 'A', F: 'D', Bb: 'G', Eb: 'C', Ab: 'F', Db: 'Bb', Gb: 'Eb', B: 'Ab', E: 'Db', A: 'F#', D: 'B', G: 'E' };
  for (const k of CYCLE_4THS) assert.equal(writtenKeyName(k), expected[k], `concert ${k}`);
  assert.deepEqual(writtenNames(KEY_ORDER), ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#'], 'the order you set, easiest first');
});

test('L2 · major and minor scales in all 12 keys: one letter per step, sharps or flats, never both', () => {
  for (const concept of ['major', 'aeolian', 'dorian', 'mixolydian', 'harmonic-minor', 'melodic-minor']) {
    for (const k of CYCLE_4THS) {
      const line = patternLine(concept, 'straight', k)!;
      assert.ok(line, `${concept} in ${k}`);
      const notes = line.notation.lines.flatMap(l => l.notes);
      const up = notes.slice(0, 8);
      const letters = up.map(n => notePosition(n).letterIndex);
      for (let i = 1; i < letters.length; i++) assert.equal((letters[i] - letters[i - 1] + 7) % 7, 1, `${concept} ${k}: ${up.map(n => n.key).join(' ')}`);
      const acc = accidentals(up.map(n => n.key)).filter(Boolean);
      const sharps = acc.some(a => a.includes('#'));
      const flats = acc.some(a => a.includes('b'));
      // Harmonic/melodic minor raise a degree: a sharp in a flat key is right there, so only check the modes
      if (!/harmonic|melodic/.test(concept)) assert.ok(!(sharps && flats), `${concept} ${k} mixes: ${up.map(n => n.key).join(' ')}`);
      assert.ok(!acc.some(a => a.length > 1), `${concept} ${k}: no double sharps or flats in ${up.map(n => n.key).join(' ')}`);
    }
  }
});

test('L3 · every concept × its ladder patterns × 12 keys: written out within the alto range, or cleanly skipped', () => {
  let made = 0;
  for (const c of library.concepts) {
    for (const p of ladderFor(c.type)) {
      for (const k of CYCLE_4THS) {
        const line = patternLine(c.id, p, k);
        if (!line) continue;
        made++;
        const notes = line.notation.lines.flatMap(l => l.notes).map(n => notePosition(n).absolute);
        assert.ok(notes.length > 0);
        assert.ok(Math.min(...notes) >= 46 && Math.max(...notes) <= 79, `${c.id} ${p} ${k}: ${Math.min(...notes)}–${Math.max(...notes)}`);
        assert.equal(line.midi.length, notes.length);
        assert.ok(line.midi.every((m, i) => m === notes[i] + 3), 'concert = written − major 6th');
      }
    }
  }
  assert.ok(made > 500, `${made} lines`);
});

test('L4 · key status and the two-day rule', () => {
  const row = (best: number, reached: boolean): PatternKeyRow => ({ itemId: 'x', pattern: 'straight', writtenKey: 'C', bestBpm: best, reachedTarget: reached, updatedAt: new Date().toISOString() });
  assert.equal(keyStatus(undefined, 120), 'new');
  assert.equal(keyStatus(row(80, false), 120), 'started');
  assert.equal(keyStatus(row(120, false), 120), 'almost');
  assert.equal(keyStatus(row(120, true), 120), 'learned');
});

test('L5 · the ramp: two good sessions add a key, a miss takes one away, 2 to 4', () => {
  let r = { newKeys: 2, streak: 0 };
  const seen: number[] = [];
  for (const ok of [true, true, true, true, true, true, false, false, true]) seen.push((r = nextRamp(r, ok)).newKeys);
  assert.deepEqual(seen, [2, 3, 3, 4, 4, 4, 3, 2, 2]);
});

test('L6 · new keys: unfinished first, then easiest; never past the daily cap', () => {
  const t = new Date().toISOString();
  const rows: PatternKeyRow[] = [
    { itemId: 'x', pattern: 'straight', writtenKey: storedKey(KEY_ORDER[5]), bestBpm: 90, reachedTarget: false, updatedAt: t },
  ];
  const s = patternSession(rows, { pattern: 'straight', perSession: 3 });
  assert.deepEqual(s.newKeys, [KEY_ORDER[5], KEY_ORDER[0], KEY_ORDER[1]]);
  const learnedToday = KEY_ORDER.slice(0, NEW_KEYS_PER_DAY).map(k => ({ itemId: 'x', pattern: 'straight', writtenKey: storedKey(k), bestBpm: 120, reachedTarget: true, updatedAt: t }));
  assert.equal(patternSession(learnedToday, { pattern: 'straight', perSession: 4 }).newKeys.length, 0);
});

const g = (id: string, position: number, extra: Partial<GoalProgress> = {}) =>
  ({ id, position, status: 'active', targetDate: null, ...extra }) as GoalProgress;

test('L7 · rotation: 1, 2, 1, 3; with two goals 1, 2, 1; a due date jumps the queue', () => {
  const three = [g('a', 1), g('b', 2), g('c', 3)];
  const today = '2026-12-17';
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(n => pickFocusGoal(three, today, n)!.id), ['a', 'b', 'a', 'c', 'a', 'b', 'a', 'c']);
  assert.deepEqual([0, 1, 2, 3].map(n => pickFocusGoal(three.slice(0, 2), today, n)!.id), ['a', 'b', 'a', 'a']);
  assert.deepEqual(upcomingFocus(three, today, 0).map(x => x.id), ['a', 'b', 'c']);
  assert.deepEqual(upcomingFocus(three, today, 1).map(x => x.id), ['b', 'a', 'c']);
  const due = [g('a', 1), g('b', 2), g('c', 3, { targetDate: '2026-12-25' })];
  assert.equal(pickFocusGoal(due, today, 0)!.id, 'c');
  const far = [g('a', 1), g('b', 2), g('c', 3, { targetDate: '2027-03-01' })];
  assert.equal(pickFocusGoal(far, today, 0)!.id, 'a');
});

test('L8 · a goal that finishes after a pattern only counts that far up the ladder', () => {
  const ladder = ladderFor('scale');
  assert.deepEqual(goalLadder({ finishPattern: 'straight' }, ladder), ['straight']);
  assert.deepEqual(goalLadder({ finishPattern: null }, ladder), ladder);
  assert.deepEqual(goalLadder({ finishPattern: 'not-on-it' }, ladder), ladder);
});

test('L-stage · the tune stage is read off the ladder: Melody, then Backing, then Improv', async () => {
  const { ladderState, progressKey } = await import('@/lib/tuneLadder');
  const chords = Array.from({ length: 32 }, () => 'C:maj7'); // AABA, 4 parts
  const fresh = ladderState(chords, []);
  assert.equal(fresh.stage, 'Melody');
  const row = (s: (typeof fresh.steps)[number]) => ({ rung: s.rung.id, startBar: s.part?.startBar ?? 0, endBar: s.part?.endBar ?? 0, completedAt: '2026-12-20T10:00:00Z' });
  const upTo = (ids: string[]) => fresh.steps.filter(s => ids.includes(s.rung.id)).map(row);
  assert.equal(ladderState(chords, upTo(['listen', 'sing'])).stage, 'Melody', 'melody by ear still to do');
  assert.equal(ladderState(chords, upTo(['listen', 'sing', 'melody'])).stage, 'Backing');
  assert.equal(ladderState(chords, upTo(['listen', 'sing', 'melody', 'roots', 'guides', 'arpeggios', 'recording'])).stage, 'Backing', 'other keys still to do');
  assert.equal(ladderState(chords, upTo(['listen', 'sing', 'melody', 'roots', 'guides', 'arpeggios', 'recording', 'keys'])).stage, 'Improv');
  assert.ok(progressKey);
});

test("L20 · a tune's item starts in the tune's key, then the usual order; progress is kept", () => {
  const item = { topic: 'E minor II–V–I – Autumn Leaves', forTune: 'autumn-leaves' };
  const first = tuneKeyOf(item, true)!;
  const row = (written: string, extra: Partial<PatternKeyRow>): PatternKeyRow => ({ itemId: 'x', pattern: 'chord-tones', writtenKey: written, bestBpm: 0, reachedTarget: false, updatedAt: '2026-12-01T12:00:00Z', ...extra });
  const today = (rows: PatternKeyRow[], f?: string) => writtenNames(patternSession(rows, { pattern: 'chord-tones', first: f }).newKeys, true);
  assert.deepEqual(today([]), ['C', 'G'], 'before: the easiest keys');
  assert.deepEqual(today([], first), ['C#', 'C'], 'the key you play it in on alto, then the easiest');
  assert.deepEqual(today([row('G', { bestBpm: 80 })], first), ['C#', 'G'], 'a key you started comes next');
  assert.deepEqual(today([row(storedKey(first), { bestBpm: 120, reachedTarget: true })], first), ['C', 'G'], 'learned: on to the rest');
  assert.equal(patternSession([], { pattern: 'chord-tones', first }).order.length, 12);

  // Guide tones name no key: the tune's own, when it's the same mode
  const guide = { topic: 'Guide tones (3rds and 7ths) through the changes – Autumn Leaves', forTune: 'autumn-leaves' };
  assert.equal(tuneKeyOf(guide, true, { concertKey: 'E minor' }), 'E');
  assert.equal(tuneKeyOf(guide, false, { concertKey: 'E minor' }), undefined);
  // Not for a tune: easiest first, as before
  assert.equal(tuneKeyOf({ topic: 'All major scales in 12 keys', forTune: 'skill:major' }, false), undefined);
  assert.equal(tuneKeyOf({ topic: 'C major scale', forTune: '' }, false), undefined);
});
