// The sheet music the app writes for a tune: the right key, the recording's changes, full bars.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasMelody, leadSheet, type LeadSheetData, type SheetBar } from '@/lib/leadSheet';
import { notePosition } from '@/lib/notation';
import { setPlayer, player } from '@/lib/player';
import { matchRecording } from '@/lib/recordingKey';
import { getTune, tunes } from '@/lib/tunes';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BEATS: Record<string, number> = { w: 4, h: 2, q: 1, '8': 0.5, '16': 0.25 };
const beats = (b: SheetBar) => b.notes.reduce((n, x) => n + (BEATS[x.duration] * (x.dots ? 1.5 : 1) * (x.triplet ? 2 : 3)) / 3, 0);
const names = (b: SheetBar) => b.notes.map(n => n.note?.key ?? 'r').join(' ');
const symbols = (b: SheetBar) => b.chords.map(c => c.symbol).join(' ');

/** The chords a recording plays over its first full head, as the player reads them. */
function recorded(tuneId: string, youtubeId: string): string[] {
  const t = JSON.parse(fs.readFileSync(path.join(root, `data/tunes/timings/${youtubeId}.json`), 'utf8'));
  const from = t.sections.find((s: { name: string }) => /head/i.test(s.name)).bar;
  return getTune(tuneId)!.chordChanges.map((_, i) => t.chords[from + i] ?? '');
}

afterEach(() => setPlayer(null));

test('L1 · Autumn Leaves follows the key of the recording: Bill Evans, then Nat King Cole', () => {
  const tune = getTune('autumn-leaves')!;
  const evans = leadSheet(tune, recorded('autumn-leaves', 'C1mMsz2I1c8'))!;
  assert.equal(evans.kind, 'guides'); // still in copyright: no melody
  assert.equal(evans.key, 'E minor'); // G minor concert
  assert.deepEqual(evans.bars.slice(0, 3).map(symbols), ['Am7', 'D7', 'Gmaj7']);
  assert.equal(evans.offset, 1); // that head is marked a bar out: its first bar is the form's second
  const cole = leadSheet(tune, recorded('autumn-leaves', 'YVedK1VUfLM'))!;
  assert.equal(cole.key, 'B minor'); // D minor concert
  // No timings: the catalog's key, which is Bill Evans's
  assert.equal(leadSheet(tune, null)!.key, 'E minor');
});

test('L2 · a public domain melody, moved to the key and the horn', () => {
  const tune = getTune('oh-lady-be-good')!;
  const sheet = leadSheet(tune, null)!; // G concert, E on alto
  assert.equal(sheet.kind, 'melody');
  assert.equal(sheet.key, 'E major');
  assert.deepEqual([sheet.composer, sheet.year], ['George Gershwin', 1924]);
  assert.equal(names(sheet.bars[0]), 'b/4 a/4 g#/4'); // D C B concert
  setPlayer({ ...player(), instrument: 'tenor' });
  const tenor = leadSheet(tune, null)!;
  assert.equal(tenor.key, 'A major');
  assert.equal(names(tenor.bars[0]), 'e/5 d/5 c#/5');
});

test('L3 · every melody: as many bars as the form, each bar full, on the horn, in every key', () => {
  const free = tunes.filter(t => hasMelody(t.id));
  assert.equal(free.length, 11);
  for (const t of free) {
    for (let shift = 0; shift < 12; shift++) {
      const key = `${['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'][shift]} major`;
      const s = leadSheet({ ...t, concertKey: key }, null)!;
      assert.equal(s.kind, 'melody');
      assert.ok(s.year! <= 1930, `${t.id} is out of copyright`);
      assert.equal(s.bars.length, t.chordChanges.length, t.id);
      const full = beats(s.bars[0]);
      for (const b of s.bars) assert.ok(Math.abs(beats(b) - full) < 0.01, `${t.id} bar ${b.bar}`);
      for (const n of s.bars.flatMap(b => b.notes)) {
        if (!n.note) continue;
        const { absolute } = notePosition(n.note);
        assert.ok(absolute >= 46 && absolute <= 77, `${t.id} in ${key}: ${n.note.key}`);
        assert.ok(Math.abs(n.note.accidental) <= 1, `${t.id} in ${key}: ${n.note.key}`);
      }
    }
  }
});

test('L4 · every other tune gets its guide-tone line, in full bars', () => {
  for (const t of tunes.filter(x => !hasMelody(x.id))) {
    const s = leadSheet(t, null) as LeadSheetData;
    assert.equal(s.kind, 'guides', t.id);
    assert.equal(s.bars.length, t.chordChanges.length, t.id);
    const perBar = Number(t.timeSignature?.split('/')[0]);
    for (const b of s.bars) assert.ok(Math.abs(beats(b) - perBar) < 0.01, `${t.id} bar ${b.bar}: ${beats(b)}`);
  }
});

test('L5 · how far a recording is from the catalog, also when its head is marked a bar out', () => {
  const catalog = ['A:min7', 'D:7', 'G:maj7', 'C:maj7'];
  assert.deepEqual(matchRecording(catalog, ['C:min7', 'F:7', 'A#:maj7', 'D#:maj7']), { shift: 3, fit: 1, offset: 0 });
  assert.deepEqual(matchRecording(catalog, catalog), { shift: 0, fit: 1, offset: 0 });
  const early = matchRecording(catalog, ['C:min7 F:7', 'A#:maj7', 'D#:maj7', 'A:hdim7']);
  assert.deepEqual([early.shift, early.offset], [3, 1]);
  assert.deepEqual(matchRecording(catalog, ['', '', '', '']), { shift: 0, fit: 0, offset: 0 });
});

test('L6 · every recording with timings: a sheet with full bars, and a melody over chords that fit it', () => {
  let synced = 0;
  for (const t of tunes) {
    for (const r of t.recordings.filter(x => x.annotated)) {
      if (!fs.existsSync(path.join(root, `data/tunes/timings/${r.youtubeId}.json`))) continue;
      const timing = JSON.parse(fs.readFileSync(path.join(root, `data/tunes/timings/${r.youtubeId}.json`), 'utf8'));
      for (const { bar } of timing.sections.slice(0, 3)) {
        const chords = t.chordChanges.map((_, i) => timing.chords[bar + i] ?? '');
        const s = leadSheet(t, chords, timing.beatsPerBar)!;
        assert.equal(s.bars.length, t.chordChanges.length);
        if (s.kind === 'guides') for (const b of s.bars) assert.ok(Math.abs(beats(b) - timing.beatsPerBar) < 0.01, `${r.youtubeId} bar ${b.bar}: ${beats(b)}`);
      }
      synced++;
    }
  }
  assert.ok(synced > 300, `${synced}`);
});
