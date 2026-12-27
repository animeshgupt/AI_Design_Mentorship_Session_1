// The licks that close a session: the data adds up, every key fits the horn, and one follows another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatsOf, findLick, licks, knownLick, lickChord, lickSheet, lickSound, newLick } from '@/lib/licks';
import { noteName, notePosition } from '@/lib/notation';
import { keyOrder } from '@/lib/patternCoach';
import type { SheetNote } from '@/lib/leadSheet';

const beats = (notes: SheetNote[]) => notes.reduce((n, x) => n + beatsOf(x), 0);
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.001, `${what}: ${a}, not ${b}`);
const written = (id: string, key: string) => {
  const s = lickSheet(findLick(id)!, key);
  return [...(s.pickup?.notes ?? []), ...s.bars.flatMap(b => b.notes)].flatMap(n => (n.note && !n.tied ? [noteName(n.note)] : [])).join(' ');
};
const log = (id: string, ...days: string[]) => days.map(d => ({ notion_id: `routine:lick:${id}`, practiced_at: d }));

test('every lick fills its bars and stays on the horn in all 12 keys', () => {
  assert.equal(new Set(licks.map(l => l.id)).size, licks.length);
  for (const l of licks) {
    assert.equal(l.chords.length, l.bars.length, l.id);
    for (const key of keyOrder()) {
      const s = lickSheet(l, key);
      s.bars.forEach(b => near(beats(b.notes), 4, `${l.id} bar ${b.bar}`));
      if (s.pickup) assert.ok(beats(s.pickup.notes) < 4, l.id);
      for (const n of [...(s.pickup?.notes ?? []), ...s.bars.flatMap(b => b.notes)]) {
        if (!n.note) continue;
        const { absolute } = notePosition(n.note);
        assert.ok(absolute >= 46 && absolute <= 77, `${l.id} on ${lickChord(l, key).name}: ${noteName(n.note)} is off the horn`);
      }
    }
  }
});

test('The Lick is 1 2 b3 4 2 b7 1, in the written key', () => {
  assert.equal(lickChord(findLick('the-lick')!, 'Eb').name, 'Dm7'); // concert Fm7 on alto
  assert.equal(written('the-lick', 'Eb'), 'D E F G E C D');
});

test('the sound follows the rhythm: a pickup at the end of a bar, late off-beats, a tie as one note', () => {
  const { midi, rhythm } = lickSound(lickSheet(findLick('impressions')!, 'C'));
  assert.equal(midi.length, 8);
  assert.equal(rhythm.beats, 12);
  near(rhythm.notes[0].at, 3.6, 'the pickup');
  near(rhythm.notes[1].at, 4, 'the first beat');
  const lick = lickSound(lickSheet(findLick('the-lick')!, 'C'));
  assert.equal(lick.midi.length, 7);
  near(lick.rhythm.notes[6].at + lick.rhythm.notes[6].beats, 6, 'the last note rings on through the tie');
  const triplets = lickSound(lickSheet(findLick('blues-run')!, 'C')).rhythm.notes;
  near(triplets[1].at, 1 / 3, 'a triplet');
});

test('a new lick comes in one key; it then closes the next sessions in the keys played, and the next one follows', () => {
  const T = '2026-01-10';
  const fresh = (rows: ReturnType<typeof log>) => newLick(rows, T, 5);
  const known = (rows: Parameters<typeof knownLick>[0]) => knownLick(rows, T, 5);
  assert.deepEqual([fresh([])!.lick, fresh([])!.part], [{ id: 'the-lick', keys: keyOrder().slice(0, 1) }, 'new']);
  assert.equal(known([]), null, 'nothing to end on yet');
  assert.deepEqual(fresh(log('the-lick', T)), fresh([]), "today's own session doesn't count");
  // Two sessions in (a row per key on the same day is one): it closes, nothing new
  const two = log('the-lick', '2026-01-08', '2026-01-09', '2026-01-09');
  assert.equal(fresh(two), null);
  assert.deepEqual([known(two)!.lick.id, known(two)!.part], ['the-lick', 'fun']);
  const second = lickChord(licks[0], keyOrder()[1]).key;
  assert.deepEqual(known([{ ...two[0], key: second }])!.lick.keys, [keyOrder()[1]], 'only keys you have played');
  // Three sessions: the next one, ending on the first
  const three = log('the-lick', '2026-01-07', '2026-01-08', '2026-01-09');
  assert.equal(fresh(three)!.lick.id, licks[1].id);
  assert.equal(known(three)!.lick.id, 'the-lick');
  const all = licks.flatMap((l, i) => log(l.id, '2025-01-01', '2025-01-02', `2025-02-${10 + ((i + 5) % licks.length)}`));
  assert.equal(fresh(all), null);
  assert.equal(known(all)!.lick.id, licks[5].id, 'once all are learned, the one played longest ago');
});
