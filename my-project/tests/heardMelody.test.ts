// The melody written out from a recording: finding the file's place, putting notes in bars, fixing them.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixNote, matchFile, placeNotes, type HeardNote, type MelodyNote } from '@/lib/heardMelody';
import { chorusLines, wav } from '@/lib/writeOut';
import { GET, POST } from '@/app/api/tunes/transcribe/route';
import { NextRequest } from 'next/server';
import { hasMelody, leadSheet, type SheetBar } from '@/lib/leadSheet';
import { notePosition } from '@/lib/notation';
import { player, setPlayer } from '@/lib/player';
import { getTune, tunes } from '@/lib/tunes';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BEATS: Record<string, number> = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25 };
const beats = (b: SheetBar) => b.notes.reduce((n, x) => n + (BEATS[x.duration] * (x.dots ? 1.5 : 1) * (x.triplet ? 2 : 3)) / 3, 0);

// The same "random" numbers every run
function dice(seed = 7) {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) / 2147483647);
}

/** A published melody as a list of notes, from the sheet the app writes for it. */
function published(tuneId: string): { notes: MelodyNote[]; bars: number; perBar: number } {
  const sheet = leadSheet(getTune(tuneId)!, null)!;
  const perBar = beats(sheet.bars[0]);
  const notes: MelodyNote[] = [];
  let at = 0;
  let held = false;
  for (const n of sheet.bars.flatMap(b => b.notes)) {
    const length = beats({ bar: 1, notes: [n], chords: [] });
    if (n.note) {
      if (held) notes[notes.length - 1].beats += length;
      else notes.push({ at, beats: length, midi: notePosition(n.note).absolute + 12 - 9 }); // alto → concert
    }
    held = !!n.note && n.tied;
    at += length;
  }
  return { notes, bars: sheet.bars.length, perBar };
}

afterEach(() => setPlayer(null));

test('H1 · a melody played with swing and loose timing lands back on the right beats', () => {
  const free = tunes.filter(t => hasMelody(t.id));
  for (const bpm of [80, 140, 220]) {
    let right = 0;
    let total = 0;
    for (const t of free) {
      const { notes, bars, perBar } = published(t.id);
      const roll = dice();
      const spb = 60 / bpm;
      const time = (b: number) => (Math.abs((b % 1) - 0.5) < 0.01 ? Math.floor(b) + 0.62 : b) * spb + 3;
      // A little behind the beat, as players are
      const heard: HeardNote[] = notes.map(n => {
        const start = time(n.at) + 0.03 + (roll() - 0.5) * 0.04;
        return { start, end: Math.max(start + 0.06, start + n.beats * spb * 0.9), midi: n.midi };
      });
      const lines = Array.from({ length: bars + 1 }, (_, i) => 3 + i * perBar * spb);
      const got = placeNotes(heard, lines, 0, perBar);
      total += notes.length;
      right += notes.filter(n => got.some(g => g.midi === n.midi && Math.abs(g.at - n.at) < 0.01)).length;
    }
    assert.ok(right / total > (bpm > 200 ? 0.85 : 0.93), `${bpm} bpm: ${right} of ${total}`);
  }
});

test('H2 · stray low notes and extra ornaments are left out, and nothing overlaps', () => {
  const bars = [0, 2, 4, 6, 8];
  const heard = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((start, i) => ({ start, end: start + 0.45, midi: 70 + (i % 3) }));
  const got = placeNotes([...heard, { start: 4.2, end: 4.5, midi: 41 }].sort((a, b) => a.start - b.start), bars, 0, 4);
  assert.equal(got.length, 8);
  assert.deepEqual(got.map(n => n.at), [0, 1, 2, 3, 4, 5, 6, 7]);
  got.slice(1).forEach((n, i) => assert.ok(got[i].at + got[i].beats <= n.at + 0.001));
  assert.deepEqual(placeNotes([], bars, 0, 4), []);
});

test('H3 · every heard sheet has full bars, on the horn, with every sounding note there', () => {
  const tune = getTune('all-the-things-you-are')!;
  const roll = dice(3);
  const grids = [[0, 0.25, 0.5, 0.75], [0, 1 / 3, 2 / 3]];
  for (const instrument of ['alto', 'tenor'] as const) {
    setPlayer({ ...player(), instrument });
    for (let round = 0; round < 60; round++) {
      const at = new Set<number>();
      for (let b = -2; b < tune.chordChanges.length * 4; b++) {
        const grid = grids[Math.floor(roll() * 2)];
        for (const place of grid) if (roll() < 0.4) at.add(b + place);
      }
      const starts = [...at].sort((a, b) => a - b);
      const heard = starts.map((s, i) => ({ at: s, beats: Math.min(0.5 * (1 + Math.floor(roll() * 6)), (starts[i + 1] ?? Infinity) - s), midi: 45 + Math.floor(roll() * 45) }));
      const sheet = leadSheet(tune, null, 4, heard)!;
      assert.equal(sheet.kind, 'heard');
      assert.equal(sheet.bars.length, tune.chordChanges.length);
      for (const b of sheet.bars) {
        assert.ok(Math.abs(beats(b) - 4) < 0.02, `bar ${b.bar} has ${beats(b)} beats`);
        // Triplets are drawn in threes
        assert.equal(b.notes.filter(n => n.triplet).length % 3, 0);
        for (const n of b.notes) {
          if (!n.note) continue;
          const { absolute } = notePosition(n.note);
          assert.ok(absolute >= 46 && absolute <= 77, n.note.key);
        }
      }
      const shown = new Set(sheet.bars.flatMap(b => b.notes.map(n => n.of)));
      heard.forEach((n, i) => n.at >= 0 && assert.ok(shown.has(i), `note at ${n.at} is missing`));
    }
  }
});

test("H4 · notes are spelled for the recording's key and its chords", () => {
  const tune = getTune('autumn-leaves')!; // G minor concert, E minor on alto
  const heard = [67, 69, 70, 75, 66].map((midi, i) => ({ at: i, beats: 1, midi }));
  const sheet = leadSheet(tune, null, 4, heard)!;
  assert.equal(sheet.key, 'E minor');
  assert.deepEqual(sheet.bars[0].notes.map(n => n.note!.key), ['e/5', 'f#/5', 'g/5', 'c/6']);
  assert.equal(sheet.bars[1].notes[0].note!.key, 'd#/5');

  // Out of the key, a note is named as the chord names it: C# over Amaj7 in F major, not Db
  const things = getTune('all-the-things-you-are')!;
  const third = leadSheet(things, null, 4, [{ at: 24, beats: 4, midi: 64 }])!; // bar 7, C major at concert pitch
  assert.equal(third.key, 'F major');
  assert.equal(third.bars[6].notes[0].note!.key, 'c#/5');
});

test('H5 · a file is lined up with the video by its chords', () => {
  const timing = JSON.parse(fs.readFileSync(path.join(root, 'data/tunes/timings/ZBCEnEk4WDI.json'), 'utf8'));
  const PCS: Record<string, number[]> = { maj7: [0, 4, 7, 11], min7: [0, 3, 7, 10], '7': [0, 4, 7, 10], hdim7: [0, 3, 6, 10], maj6: [0, 4, 7, 9] };
  const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const rate = 11025;
  const starts = 7.3; // the file has 7.3 s before the video begins
  const samples = new Float32Array(Math.ceil((timing.end + starts + 2) * rate));
  const roll = dice(11);
  for (let i = 0; i < samples.length; i++) samples[i] = (roll() - 0.5) * 0.1;
  let last: number[] = [];
  timing.bars.forEach((from: number, i: number) => {
    const to = timing.bars[i + 1] ?? timing.end;
    const names: string[] = timing.chords[i].split(' ').filter(Boolean);
    (names.length ? names : ['']).forEach((name, k, all) => {
      const m = /^([A-G])(#?):?(\w*)/.exec(name);
      if (m) last = (PCS[m[3]] ?? [0, 4, 7]).map(x => x + NAMES[m[1]] + (m[2] ? 1 : 0));
      const a = Math.round((from + ((to - from) * k) / all.length + starts) * rate);
      const b = Math.round((from + ((to - from) * (k + 1)) / all.length + starts) * rate);
      for (const pc of last) {
        const hz = 440 * 2 ** ((60 + (pc % 12) - 69) / 12);
        for (let n = a; n < b; n++) samples[n] += 0.1 * Math.sin((2 * Math.PI * hz * n) / rate);
      }
    });
  });
  const match = matchFile(samples, rate, timing)!;
  assert.ok(Math.abs(match.offset - starts) <= 0.15, `offset ${match.offset}`);
  assert.equal(match.sure, true);
  // Noise fits nowhere; a clip far too short can't be placed
  assert.equal(matchFile(samples.map(() => roll() - 0.5), rate, timing)!.sure, false);
  assert.equal(matchFile(samples.slice(0, rate * 5), rate, timing), null);
});

test('H6 · fixing a note', () => {
  const notes = [0, 1, 2].map(at => ({ at, beats: 1, midi: 70 + at }));
  assert.equal(fixNote(notes, 1, 'up').notes[1].midi, 72);
  assert.equal(fixNote(notes, 1, 'down').notes[1].midi, 70);
  assert.deepEqual(fixNote(notes, 1, 'later').notes.map(n => [n.at, n.beats]), [[0, 1.5], [1.5, 0.5], [2, 1]]);
  assert.deepEqual(fixNote(notes, 1, 'earlier').notes.map(n => [n.at, n.beats]), [[0, 0.5], [0.5, 1.5], [2, 1]]);
  const once = fixNote(notes, 1, 'later').notes;
  assert.equal(fixNote(once, 1, 'later').notes, once); // no further: the next note is there
  assert.deepEqual(fixNote(notes, 2, 'remove'), { notes: notes.slice(0, 2), index: 1 });
  assert.equal(fixNote(notes.slice(0, 1), 0, 'remove').index, null);
  const added = fixNote([{ at: 0, beats: 2, midi: 70 }], 0, 'add');
  assert.deepEqual(added, { notes: [{ at: 0, beats: 1, midi: 70 }, { at: 1, beats: 1, midi: 70 }], index: 1 });
});

test('H7 · the bar lines of a chorus, with one bar in front', () => {
  const timing = { beatsPerBar: 4, bars: [10, 12, 14, 17], end: 20, chords: [] };
  assert.deepEqual(chorusLines(timing, 1, 2), [10, 12, 14, 17]);
  assert.deepEqual(chorusLines(timing, 2, 2), [12, 14, 17, 20]);
  assert.deepEqual(chorusLines(timing, 0, 2), [7.5, 10, 12, 14]); // none before the first: a bar's length earlier
});

test('H8 · the file sent to the transcriber is a mono 16-bit WAV', async () => {
  const blob = wav(new Float32Array([0, 1, -1, 2]), 44100);
  const view = new DataView(await blob.arrayBuffer());
  assert.equal(view.byteLength, 52);
  assert.equal(view.getUint32(24, true), 44100);
  assert.deepEqual([44, 46, 48, 50].map(i => view.getInt16(i, true)), [0, 32767, -32767, 32767]);
});

test('H9 · without a transcriber the app does not offer it, and says so when it fails', async () => {
  const send = (body: string) => POST(new NextRequest('http://app.test/api/tunes/transcribe', { method: 'POST', body }));
  const real = globalThis.fetch;
  try {
    delete process.env.TRANSCRIBER_URL;
    assert.deepEqual(await GET().json(), { available: false });
    assert.equal((await send('x')).status, 501);

    process.env.TRANSCRIBER_URL = 'http://transcriber.test';
    assert.deepEqual(await GET().json(), { available: true });
    globalThis.fetch = async () => Response.json({ notes: [{ start: 0, end: 1, midi: 60 }] });
    assert.deepEqual(await (await send('x')).json(), { notes: [{ start: 0, end: 1, midi: 60 }] });
    assert.equal((await send('')).status, 413);
    globalThis.fetch = async () => Response.json({ error: 'Send a mono 16-bit WAV' }, { status: 400 });
    assert.deepEqual([(await send('x')).status, await (await send('x')).json()], [502, { error: 'Send a mono 16-bit WAV' }]);
    globalThis.fetch = async () => {
      throw new TypeError('fetch failed');
    };
    assert.deepEqual(await (await send('x')).json(), { error: "The transcriber isn't running" });
  } finally {
    globalThis.fetch = real;
    delete process.env.TRANSCRIBER_URL;
  }
});
