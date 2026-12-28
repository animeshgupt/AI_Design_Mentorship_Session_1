// G. Drills: name the note by ear, reading speed, and answering on the horn through the mic.
// Pitch detection runs on made-up sax-like waves; in-memory Supabase (tests/fakes.ts).

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { db, resetAll, today } from './fakes';
import * as quizRoute from '@/app/api/quiz/route';
import * as readingRoute from '@/app/api/reading/route';
import { buildCard, generalKeys, noteDrillKeys, NOTE_PAD } from '@/lib/quiz';
import { detectPitch, hzToMidi, nameOfPc, NoteListener, pcOfName, writtenPcOf } from '@/lib/pitch';
import { medianMs, READING_SIZE, readingName, readingNotes, readingPc, readingRecord, type ReadingRun } from '@/lib/reading';
import { notePosition } from '@/lib/notation';
import { drillContext, drillTitle } from '@/lib/patternCoach';

beforeEach(() => resetAll());

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'http://app.test'), { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
const json = async (r: Response) => ({ status: r.status, ...(await r.json()) });
const T = today();
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const RATE = 48000;

/** A reedy tone: a weak fundamental under louder overtones, like a sax, plus a little noise. */
function saxWave(freq: number, n = 2048, amp = 0.3): Float32Array {
  const buf = new Float32Array(n);
  const partials = [0.5, 1, 0.8, 0.6, 0.4, 0.3];
  let seed = 7;
  for (let i = 0; i < n; i++) {
    let v = 0;
    partials.forEach((a, k) => (v += a * Math.sin((2 * Math.PI * freq * (k + 1) * i) / RATE + k)));
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    buf[i] = (amp * v) / 3 + 0.01 * (seed / 0x7fffffff - 0.5);
  }
  return buf;
}

// ─── Hearing the horn ────────────────────────────────────────────────────────

test('pitch: finds the note of a sax-like tone across the alto range (low Bb to high F#)', () => {
  // Concert Db3 (49) … A5 (81): the alto's written Bb3 … F#6
  for (let m = 49; m <= 81; m++) {
    const f = detectPitch(saxWave(hz(m)), RATE);
    assert.ok(f, `heard nothing at MIDI ${m}`);
    assert.ok(Math.abs(hzToMidi(f!) - m) < 0.3, `MIDI ${m}: heard ${hzToMidi(f!).toFixed(2)}`);
  }
});

test('pitch: silence and noise are not notes', () => {
  assert.equal(detectPitch(new Float32Array(2048), RATE), null);
  const noise = new Float32Array(2048);
  let s = 3;
  for (let i = 0; i < noise.length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    noise[i] = 0.3 * (s / 0x7fffffff - 0.5);
  }
  assert.equal(detectPitch(noise, RATE), null);
});

test('pitch: concert pitch becomes the written alto note (a major 6th up)', () => {
  assert.equal(nameOfPc(writtenPcOf(63)), 'C'); // concert Eb4 → written C
  assert.equal(nameOfPc(writtenPcOf(60)), 'A'); // concert C4 → written A
  assert.equal(nameOfPc(writtenPcOf(66), true), 'D#'); // concert F#4 → written D#
  assert.equal(pcOfName('Bb'), 10);
  assert.equal(pcOfName('H'), null);
});

test('listener: a note counts once it holds steady, once, until it stops or changes', () => {
  const l = new NoteListener(4);
  const A = hz(69);
  assert.deepEqual([A, A, A].map(f => l.push(f)), [null, null, null]);
  assert.equal(l.push(A), 69);
  assert.equal(l.push(A), null); // still the same note
  // Held through a reset (the next question): doesn't answer again
  l.reset();
  assert.deepEqual([A, A, A, A, A].map(f => l.push(f)), [null, null, null, null, null]);
  // Stop, then play it again: counts
  l.push(null);
  assert.deepEqual([A, A, A, A].map(f => l.push(f)), [null, null, null, 69]);
  // Change note: counts
  assert.deepEqual([hz(71), hz(71), hz(71), hz(71)].map(f => l.push(f)), [null, null, null, 71]);
});

// ─── Name the note ──────────────────────────────────────────────────────────

test('name the note: one note on its own, named on a 12-note pad (written for alto)', () => {
  const keys = noteDrillKeys();
  assert.equal(keys.length, 12);
  for (const key of keys) {
    const c = buildCard(key)!;
    assert.equal(c.section, 'ear');
    assert.deepEqual(c.options, NOTE_PAD);
    assert.ok(c.options.every(o => /^[A-G][#b]?$/.test(o)), 'one name per note');
    assert.deepEqual(c.optionPcs, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // Just the note, no chords: heard at concert pitch, it is the written answer
    assert.deepEqual(c.audio!.groups.map(g => g.length), [1]);
    const m = c.audio!.groups[0][0];
    assert.ok(m >= 55 && m <= 66, key);
    assert.equal(writtenPcOf(m), c.answer, key);
    assert.equal(c.answer, pcOfName(key.split(':')[2]));
  }
  const c = buildCard('hear:note:Bb')!;
  assert.equal(c.options[c.answer], 'Bb');
  assert.match(c.explain, /It was Bb \(written for alto\)/);
  assert.equal(buildCard('hear:note:H'), null);
  assert.equal(buildCard('hear:note:C:4'), null);
});

test('name the note is the Ear section: 10-card rounds, missed ones first', async () => {
  assert.ok(generalKeys('ear').some(k => k.startsWith('hear:note:')));
  const r = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&mode=practice&section=ear&count=10`)));
  assert.equal(r.status, 200);
  assert.equal(r.cards.length, 10);
  for (const c of r.cards) assert.match(c.key, /^hear:note:/);
  // A missed one comes back first next time
  await quizRoute.POST(req('/api/quiz', 'POST', { key: 'hear:note:G', right: false, today: T, practice: true }));
  db.quiz_cards!.rows[0].due_on = T;
  const again = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&mode=practice&section=ear&count=10&round=1`)));
  assert.equal(again.cards[0].key, 'hear:note:G');
});

test('reading cards can be answered on the horn: each choice has its pitch', () => {
  for (const n of ['C4', 'F#4', 'Bb4', 'Eb5', 'G5']) {
    const c = buildCard(`note:${n}`)!;
    assert.deepEqual(c.optionPcs, c.options.map(o => pcOfName(o)));
  }
});

// ─── Reading speed ──────────────────────────────────────────────────────────

test('reading: 20 notes from written C4 to C6, plain spellings, never the same twice in a row', () => {
  const notes = readingNotes('seed-1');
  assert.equal(notes.length, READING_SIZE);
  assert.deepEqual(readingNotes('seed-1'), notes);
  assert.notDeepEqual(readingNotes('seed-2'), notes);
  let accidentals = 0;
  for (let s = 0; s < 30; s++) {
    const ns = readingNotes(`s${s}`);
    ns.forEach((n, i) => {
      const abs = notePosition(n).absolute;
      assert.ok(abs >= 47 && abs <= 73, n.key); // Cb4 would be 47; C#6 is 73
      assert.ok(!['E#', 'B#', 'Fb', 'Cb'].includes(readingName(n)), n.key);
      assert.equal(readingPc(n), pcOfName(readingName(n)));
      if (i) assert.notEqual(n.key, ns[i - 1].key);
      if (n.accidental) accidentals++;
    });
  }
  const share = accidentals / (30 * READING_SIZE);
  assert.ok(share > 0.2 && share < 0.45, `accidentals ${share}`);
});

test('reading: middle time, and best only counts runs with at least 80% right', () => {
  assert.equal(medianMs([]), null);
  assert.equal(medianMs([900, 300, 600]), 600);
  assert.equal(medianMs([1000, 400, 600, 800]), 700);
  const run = (median_ms: number, correct: number): ReadingRun => ({ day: T, notes: 20, correct, median_ms, mode: 'tap' });
  const { last, best } = readingRecord([run(1500, 20), run(800, 10), run(1200, 17)]);
  assert.equal(last!.median_ms, 1500);
  assert.equal(best!.median_ms, 1200);
});

test('reading: runs are saved, and the answer compares with the run before', async () => {
  let r = await json(await readingRoute.GET());
  assert.deepEqual([r.configured, r.last, r.best], [true, null, null]);
  r = await json(await readingRoute.POST(req('/api/reading', 'POST', { today: T, notes: 20, correct: 19, medianMs: 1400, mode: 'mic' })));
  assert.deepEqual([r.saved, r.last], [true, null]);
  r = await json(await readingRoute.POST(req('/api/reading', 'POST', { today: T, notes: 20, correct: 20, medianMs: 1100 })));
  assert.equal(r.last.median_ms, 1400);
  assert.equal(db.reading_runs!.rows.length, 2);
  assert.equal(db.reading_runs!.rows[1].mode, 'tap');
  assert.equal((await readingRoute.POST(req('/api/reading', 'POST', { notes: 5, correct: 6 }))).status, 400);
});

test('reading: without the table the drill still runs, with no history', async () => {
  resetAll({ missing: ['reading_runs'] });
  const r = await json(await readingRoute.GET());
  assert.deepEqual([r.status, r.configured, r.last], [200, false, null]);
  const p = await json(await readingRoute.POST(req('/api/reading', 'POST', { today: T, notes: 20, correct: 18, medianMs: 1300 })));
  assert.deepEqual([p.status, p.saved], [200, false]);
});

test('a drill is titled in the key you are on, with its tune, recap or own name under it', () => {
  assert.equal(drillTitle('ii-v-i-minor', 'E'), 'Minor ii-V-i in E minor');
  assert.equal(drillTitle('ii-v-i-major', 'G'), 'Major ii-V-I in G');
  assert.equal(drillTitle('dom7', 'D'), 'Dominant 7 in D');
  assert.equal(drillContext('G minor II–V–I – Autumn Leaves', 'ii-v-i-minor'), 'Autumn Leaves');
  assert.equal(drillContext('Guide tones (3rds and 7ths) through the changes – Autumn Leaves', 'ii-v-i-minor'), 'Autumn Leaves');
  assert.equal(drillContext('Recap: Dorian, in 3rds, in B', 'dorian'), 'Recap');
  assert.equal(drillContext('Major scales – all 12 keys', 'major'), undefined);
  assert.equal(drillContext('Thursday licks', 'blues'), 'Thursday licks');
});
