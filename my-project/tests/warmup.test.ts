// The warm-ups' notes (data/routine.json): every one has some, a saxophone can play them, and Hear it
// gives each its written length.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineRhythm, notePosition, writtenNote } from '@/lib/notation';
import { itemNotation } from '@/lib/materials';
import { routine, routineId, warmupLines } from '@/lib/routine';

const at = (name: string) => notePosition(writtenNote(name)).absolute;
const notesOf = (id: string) => warmupLines(routineId(id))!.map(l => l.notes.map(n => notePosition(n).absolute));

test('every warm-up is written out in full bars, between low Bb and high F', () => {
  for (const ex of routine.warmup.pool) {
    const lines = itemNotation({ notionId: routineId(ex.id), topic: ex.name, isTechnique: false })!.lines;
    assert.ok(lines.length >= 1 && lines.length <= 2, `${ex.id}: two lines fit beside the tuner`);
    for (const line of lines) {
      assert.equal(line.notes.length % line.barEvery!, 0, ex.id);
      for (const n of line.notes) assert.ok(notePosition(n).absolute >= at('Bb3') && notePosition(n).absolute <= at('F6'), `${ex.id}: ${n.key}`);
    }
  }
  assert.equal(warmupLines('routine:fun-ending'), null);
});

test('overtones: each bar is a fingering, its octave, the fifth above, and two octaves', () => {
  const bars = notesOf('overtones').flatMap(l => [l.slice(0, 4), l.slice(4)]);
  assert.deepEqual(bars.map(b => b[0]), [at('Bb3'), at('B3'), at('C4'), at('C#4')]);
  for (const b of bars) assert.deepEqual(b.map(n => n - b[0]), [0, 12, 19, 24]);
});

test('Hear it: whole notes last four beats, sixteenths a quarter of one; quarters need no rhythm', () => {
  const rhythm = (id: string) => lineRhythm({ lines: warmupLines(routineId(id))!, concertLabel: '', writtenLabel: '' });
  assert.deepEqual([rhythm('long-tones')!.beats, rhythm('long-tones')!.notes[1]], [32, { at: 4, beats: 4 }]);
  assert.deepEqual([rhythm('articulation-single')!.beats, rhythm('articulation-single')!.notes[17]], [12, { at: 8.25, beats: 0.25 }]);
  assert.equal(rhythm('overtones'), undefined);
});
