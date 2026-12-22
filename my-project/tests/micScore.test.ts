// Mic scoring for tune steps (roots, guide tones, arpeggios) and teacher's work.

import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { resetAll, rows } from './fakes';
import { fetchPatternProgress } from '@/lib/patternProgress';
import * as progressRoute from '@/app/api/patterns/progress/route';
import { ASSIGNMENT_TARGET_BPM, assignmentMidi, assignmentNotation } from '@/lib/assignments';
import { chordStarts, chordTargets, scoreChordRun, type ChordTarget } from '@/lib/chordRun';
import { afterCleanRun, keyStatus } from '@/lib/patternCoach';
import { scoreRun } from '@/lib/runScore';
import { chordTools } from '@/lib/tuneLadder';
import { tunes } from '@/lib/tunes';

beforeEach(() => resetAll());

const BPM = 120;
const beat = 60 / BPM;
/** A concert MIDI note for a written pitch class (written = concert + 9). */
const concert = (pc: number) => 60 + ((pc + 3) % 12);
/** Every note of the targets, played on time, as the mic would report it. */
const perfect = (targets: ChordTarget[]) =>
  targets.flatMap(t => t.pcs.map((pc, i) => ({ midi: concert(pc), at: (t.start + (t.pcs.length > 1 ? i / 2 : 0)) * beat + 0.12 })));

// Dm7 | G7 | Cmaj7 | (carries on), concert → Bm7 | E7 | Amaj7 written
const raw = ['D:min7 % % %', 'G:7 % % %', 'C:maj7 % % %', '% % % %'];
const tools = chordTools(['D:min7', 'G:7', 'C:maj7']);
const bars = raw.map((r, i) => ({ raw: r, tools: i < 3 ? [tools[i]] : [] }));

test('M1 · chords keep their place in the bar, or share it when the catalog disagrees', () => {
  assert.deepEqual(chordStarts(2, 'A:min7 % % D:7', 4), [0, 3]);
  assert.deepEqual(chordStarts(2, 'A:min7 % % %', 4), [0, 2]);
  assert.deepEqual(chordStarts(1, undefined, 3), [0]);
});

test('M2 · each chord asks for its root, guide tone or arpeggio while it lasts', () => {
  const roots = chordTargets(bars, 'roots', 4);
  assert.deepEqual(roots, [
    { start: 0, beats: 4, pcs: [11] },
    { start: 4, beats: 4, pcs: [4] },
    { start: 8, beats: 8, pcs: [9] }, // the carried bar belongs to the last chord
  ]);
  assert.deepEqual(chordTargets(bars, 'arpeggios', 4)[0].pcs, [11, 2, 6, 9]);
  const short = chordTargets([{ raw: 'D:min7 G:7 C:maj7 %', tools }], 'arpeggios', 4);
  assert.deepEqual(short.map(t => t.pcs.length), [2, 2, 4], 'no more notes than fit as eighths');
});

test('M3 · in time is right, late or wrong is not', () => {
  const t = chordTargets(bars, 'arpeggios', 4);
  const good = perfect(t);
  assert.deepEqual(scoreChordRun(t, good, BPM), { right: 12, total: 12, ratio: 1, played: true, clean: true });
  // A bar behind the click: the notes land on the next chord
  assert.equal(scoreChordRun(t, good.map(h => ({ ...h, at: h.at + 4 * beat })), BPM).clean, false);
  assert.ok(scoreChordRun(t, good.map(h => ({ ...h, midi: h.midi + 1 })), BPM).ratio < 0.5);
  assert.equal(scoreChordRun(t, [], BPM).played, false);
});

test('M4 · 9 of 10 is clean, 8 of 10 is not; any octave counts', () => {
  const t: ChordTarget[] = Array.from({ length: 10 }, (_, i) => ({ start: i * 4, beats: 4, pcs: [i] }));
  const all = perfect(t).map((h, i) => ({ ...h, midi: h.midi + (i % 2 ? 12 : 0) }));
  assert.equal(scoreChordRun(t, all.slice(1), BPM).clean, true);
  assert.equal(scoreChordRun(t, all.slice(2), BPM).clean, false);
});

test('M5 · a root in the second half of the bar is too late', () => {
  const t = chordTargets(bars, 'roots', 4);
  assert.equal(scoreChordRun(t, perfect(t).map(h => ({ ...h, at: h.at + 1 * beat })), BPM).right, 3);
  assert.equal(scoreChordRun(t.slice(0, 2), perfect(t.slice(0, 2)).map(h => ({ ...h, at: h.at + 2.5 * beat })), BPM).right, 0);
});

test('M6 · a guide tone held over from the last chord counts, but only if it was right', () => {
  const t: ChordTarget[] = [
    { start: 0, beats: 4, pcs: [2] },
    { start: 4, beats: 4, pcs: [2] },
    { start: 8, beats: 4, pcs: [1] },
  ];
  assert.equal(scoreChordRun(t, [{ midi: concert(2), at: 0.1 }, { midi: concert(1), at: 8 * beat + 0.1 }], BPM).right, 3);
  assert.equal(scoreChordRun(t, [{ midi: concert(5), at: 0.1 }, { midi: concert(1), at: 8 * beat + 0.1 }], BPM).right, 1);
});

test('M7 · every catalog tune with changes can be scored, and a perfect run is clean', () => {
  let n = 0;
  for (const tune of tunes) {
    if (!tune.chordChanges?.length) continue;
    const perBar = Number((tune.timeSignature ?? '4/4').split('/')[0]) || 4;
    const names = tune.chordChanges.map(b => b.split(/\s+/).filter(c => c && c !== '%'));
    const flat = chordTools(names.flat());
    let i = 0;
    const tuneBars = tune.chordChanges.map((r, b) => ({ raw: r, tools: names[b].map(() => flat[i++]) }));
    for (const mode of ['roots', 'guides', 'arpeggios'] as const) {
      const t = chordTargets(tuneBars, mode, perBar);
      const s = scoreChordRun(t, perfect(t), BPM);
      assert.ok(t.length && s.clean, `${tune.title} ${mode}: ${s.right}/${s.total}`);
    }
    n++;
  }
  assert.ok(n > 100);
});

test("M8 · teacher's work: the staff's notes are what the mic listens for", () => {
  // Written A (concert C): A C D# F# G up and back down
  const midi = assignmentMidi(assignmentNotation('1 b3 b5 6 b7', 'C', 'upDown')!);
  assert.deepEqual(midi, [60, 63, 66, 69, 70, 69, 66, 63, 60]);
  const at = (bpm: number) => midi.map((m, i) => ({ midi: m, at: (i * 30) / bpm + 0.1 }));
  assert.equal(scoreRun(midi, at(60), 60, 2).clean, true);
  assert.equal(scoreRun(midi, at(50), 60, 2).clean, false, 'dragging');
});

test('M9 · a degree written twice in a row counts even if the mic hears one long note', () => {
  const midi = [60, 60, 64, 67];
  const heard = [{ midi: 60, at: 0 }, { midi: 64, at: 1 }, { midi: 67, at: 1.5 }];
  assert.equal(scoreRun(midi, heard, 60, 2).right, 4);
  assert.equal(scoreRun(midi, heard.slice(1), 60, 2).right, 2, 'not when the first was missed');
});

test('M10 · a key is done after clean runs at the target on two different days', () => {
  const run = { itemId: 'a1', pattern: 'assignment', writtenKey: 'A', targetBpm: ASSIGNMENT_TARGET_BPM };
  const slow = afterCleanRun(undefined, { ...run, bpm: 60, now: '2026-12-20T18:00:00Z' })!;
  assert.equal(keyStatus(slow, ASSIGNMENT_TARGET_BPM), 'started');
  const once = afterCleanRun(slow, { ...run, bpm: 100, now: '2026-12-20T18:10:00Z' })!;
  assert.equal(keyStatus(once, ASSIGNMENT_TARGET_BPM), 'almost');
  assert.equal(afterCleanRun(once, { ...run, bpm: 100, now: '2026-12-20T18:20:00Z' }), null, 'same day');
  const twice = afterCleanRun(once, { ...run, bpm: 100, now: '2026-12-22T18:00:00Z' })!;
  assert.equal(keyStatus(twice, ASSIGNMENT_TARGET_BPM), 'learned');
});

test("M11 · teacher's work keys are saved with the pattern keys, but don't count as a pattern", async () => {
  const post = (pattern: string) =>
    progressRoute.POST(
      new NextRequest('http://app.test/api/patterns/progress', {
        method: 'POST',
        body: JSON.stringify({ itemId: 'a1', pattern, writtenKey: 'C', bestBpm: 100, reachedTarget: true }),
      })
    );
  assert.equal((await post('assignment')).status, 200);
  assert.equal((await post('nonsense')).status, 400);
  assert.equal(rows('pattern_progress').length, 1);
  assert.equal((await fetchPatternProgress('a1')).rows.length, 1);
  assert.equal((await fetchPatternProgress()).rows.length, 0, 'goals, plans and the quiz never see them');
});
