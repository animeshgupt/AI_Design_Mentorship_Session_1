// The licks that close a session: the data adds up, every key fits the horn, and one follows another.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beatsOf, findLick, licks, lickChord, lickItem, lickSheet, lickSound } from '@/lib/licks';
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

test('a lick stays for three sessions with more keys each time, then the next one', () => {
  const at = (rows: ReturnType<typeof log>) => lickItem(rows, '2026-01-10', 5).lick;
  assert.deepEqual(at([]), { id: 'the-lick', keys: keyOrder().slice(0, 1) });
  assert.deepEqual(at(log('the-lick', '2026-01-10')), at([]), "today's own session doesn't count");
  // A row per key on the same day is one session
  assert.deepEqual(at(log('the-lick', '2026-01-08', '2026-01-09', '2026-01-09')), { id: 'the-lick', keys: keyOrder().slice(0, 5) });
  assert.equal(at(log('the-lick', '2026-01-07', '2026-01-08', '2026-01-09')).id, licks[1].id);
  const all = licks.flatMap((l, i) => log(l.id, '2025-01-01', '2025-01-02', `2025-02-${10 + ((i + 5) % licks.length)}`));
  assert.equal(at(all).id, licks[5].id, 'once all are learned, the one played longest ago');
});
