// F. The Quiz page: notation, ear and sequence cards, free practice by type, section stats.
// In-memory Supabase and Notion (tests/fakes.ts); nothing real is touched.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { db, isoDaysAgo, notion, resetAll, today } from './fakes';
import { goals } from './helpers';
import * as quizRoute from '@/app/api/quiz/route';
import { addDays, buildCard, candidateKeys, streakOf, generalKeys, practiceMix, sectionOf, sectionStats, SECTIONS, tuneCadences, type QuizCard, type QuizRow } from '@/lib/quiz';
import { concertNameFor, notePosition } from '@/lib/notation';
import { cycleKey, KEY_ORDER, storedKey } from '@/lib/patternCoach';
import { findTune } from '@/lib/tunesStore';

beforeEach(() => resetAll());

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'http://app.test'), { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
const json = async (r: Response) => ({ status: r.status, ...(await r.json()) });
const T = today();
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pcOf = (name: string) => (PC[name[0]] + (name.slice(1).match(/#/g)?.length ?? 0) - (name.slice(1).match(/b/g)?.length ?? 0) + 12) % 12;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

async function tuneMap() {
  const t = (await findTune('autumn-leaves'))!;
  return { [t.id]: { id: t.id, title: t.title, chordChanges: t.chordChanges } };
}
/** Every card the page can make: general cards in all 12 keys, plus goal and tune cards. */
async function allCards(): Promise<QuizCard[]> {
  const tunes = await tuneMap();
  const tuneId = Object.keys(tunes)[0];
  const goalKeys = candidateKeys({
    goals: [
      { id: 's', kind: 'skill', status: 'active', conceptId: 'dorian', tuneId: null },
      { id: 'c', kind: 'skill', status: 'active', conceptId: 'm7b5', tuneId: null },
      { id: 'i', kind: 'skill', status: 'active', conceptId: 'interval-P4', tuneId: null },
      { id: 'p', kind: 'skill', status: 'active', conceptId: 'ii-v-i-minor', tuneId: null },
      { id: 't', kind: 'tune', status: 'active', conceptId: null, tuneId },
    ],
    keysThisWeek: { s: KEY_ORDER, c: KEY_ORDER, i: ['C', 'G'], p: KEY_ORDER },
    patternsThisWeek: { s: ['thirds', 'digital-1235'] },
    barsThisWeek: {},
    tunes,
  });
  const keys = [...new Set([...SECTIONS.flatMap(s => generalKeys(s.id, KEY_ORDER)), ...goalKeys])];
  return keys.map(k => buildCard(k, tunes)!).filter(Boolean);
}

test('F1 · every question type gives 4 different options (12 for name the note) with exactly one right answer', async () => {
  const cards = await allCards();
  const types = new Set(cards.map(c => c.key.split(':').slice(0, c.kind === 'hear' || c.kind.startsWith('seq') ? 2 : 1).join(':')));
  for (const t of ['note', 'ivl', 'keysig', 'spell', 'name', 'wrong', 'hear:interval', 'hear:hinterval', 'hear:quality', 'hear:scale', 'hear:melody', 'hear:note', 'seqp:read', 'seqp:hear', 'seqp:tune', 'seqs:read', 'seqs:hear']) {
    assert.ok(types.has(t), `makes ${t} cards`);
  }
  for (const c of cards) {
    // Name the note offers all 12 notes (a pad); everything else is A–D
    const n = c.key.startsWith('hear:note:') ? 12 : 4;
    assert.equal(c.options.length, n, c.key);
    assert.equal(new Set(c.options).size, n, `${c.key}: ${c.options.join(' | ')}`);
    assert.ok(Number.isInteger(c.answer) && c.answer >= 0 && c.answer < n, c.key);
    if (c.optionStaffs) {
      assert.equal(c.optionStaffs.length, 4, c.key);
      const shapes = c.optionStaffs.map(l => l.notes.map(n => n.key).join());
      assert.equal(new Set(shapes).size, 4, `${c.key}: four different melodies`);
    }
  }
  // Right answers check out against the music itself
  const note = buildCard('note:F#4')!;
  assert.equal(note.options[note.answer], 'F#');
  assert.equal(note.staff![0].notes[0].key, 'f#/4');
  const ivl = buildCard('ivl:D:interval-m3:h')!;
  assert.equal(ivl.options[ivl.answer], 'Minor 3rd');
  assert.ok(ivl.staff![0].stacked);
  const sig = buildCard('keysig:Eb')!;
  assert.equal(sig.options[sig.answer], 'Eb major');
  assert.equal(sig.staff![0].keySignature, 'Eb');
  const wrong = buildCard('wrong:major:G:3')!;
  const bad = wrong.staff![0].notes[Number(wrong.options[wrong.answer].split(' ')[1]) - 1];
  assert.notEqual(notePosition(bad).absolute % 12, PC.C, 'the flagged note is the one that was changed (C)');
  // Section comes from the key alone
  assert.equal(sectionOf('keysig:D'), 'notation');
  assert.equal(sectionOf('hear:scale:dorian'), 'ear');
  assert.equal(sectionOf('seqs:hear:major:thirds:C'), 'sequences');
  assert.equal(sectionOf('connect:prog:ii-v-i-major:C'), 'sequences');
});

test('F2 · names are written for Eb alto, never concert', async () => {
  // Written G is concert Bb
  const spell = buildCard('spell:major:G')!;
  assert.equal(spell.options[spell.answer], 'G A B C D E F#');
  const seq = buildCard('seqs:read:major:straight:G')!;
  assert.match(seq.options[seq.answer], /^G Major/);
  assert.ok(seq.options.every(o => !o.startsWith('Bb ')), 'no concert key in the choices');
  assert.equal(seq.staff![0].notes[0].key, 'g/4');
  const prog = buildCard('seqp:read:ii-v-i-major:C')!;
  assert.match(prog.explain, /in C: Dm7 · G7 · Cmaj7/);
  const heard = buildCard('seqs:hear:dorian:thirds:D')!;
  assert.match(heard.prompt, /starts on D \(written\)/);
  const tunes = await tuneMap();
  const tune = Object.values(tunes)[0];
  const cad = tuneCadences(tune)[0];
  const tc = buildCard(`seqp:tune:${tune.id}:${cad.index}`, tunes)!;
  const concertRoot = tune.chordChanges[cad.bar - 1].split(':')[0];
  assert.ok(!tc.prompt.includes(`${concertRoot}m7 `), `written changes in the prompt: ${tc.prompt}`);
});

test('F3 · sequence answers are right in all 12 keys', () => {
  for (const k of KEY_ORDER) {
    const kpc = pcOf(k);
    // Which progression: ii-V-I major in written k has roots k+2, k+7, k
    const c = buildCard(`seqp:read:ii-v-i-major:${k}`)!;
    assert.ok(c, k);
    assert.equal(c.options[c.answer], 'Major ii-V-I', k);
    const roots = c.explain.split(': ')[1].split(' · ').map(s => pcOf(s.match(/^[A-G][#b]?/)![0]));
    assert.deepEqual(roots, [(kpc + 2) % 12, (kpc + 7) % 12, kpc], `${k}: ${c.explain}`);
    // Heard: the last chord's bass is the concert tonic (written − a major 6th)
    const h = buildCard(`seqp:hear:ii-v-i-major:${k}`)!;
    assert.equal(h.audio!.groups.at(-1)![0] % 12, (kpc + 3) % 12, k);
    for (const p of ['ii-v-i-minor', 'i-vi-ii-v', 'iii-vi-ii-v', 'backdoor-ii-v', 'tritone-sub', 'jazz-blues', 'minor-blues']) {
      const pc = buildCard(`seqp:read:${p}:${k}`)!;
      assert.ok(pc, `${p} in ${k}`);
      assert.equal(pc.options[pc.answer], pc.explain.split(' in ')[0], `${p} in ${k}`);
    }
    // Which scale sequence: starts on k, and the right option names k
    for (const s of ['major', 'dorian', 'mixolydian', 'melodic-minor', 'blues']) {
      for (const pattern of ['straight', 'thirds', 'digital-1235']) {
        const sc = buildCard(`seqs:read:${s}:${pattern}:${k}`)!;
        assert.ok(sc, `${s} ${pattern} in ${k}`);
        const first = sc.staff![0].notes[0];
        assert.equal(notePosition(first).absolute % 12, kpc, `${s} ${pattern} starts on ${k}`);
        assert.equal(pcOf(sc.options[sc.answer].split(' ')[0]), kpc, sc.options[sc.answer]);
      }
    }
  }
});

test('F4 · free practice moves the spacing but doesn\'t finish today\'s set', async () => {
  await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight' });
  const item = notion.pages.find(p => String(JSON.stringify(p.properties.Tune)).includes('for:skill:major'))!;
  db.pattern_progress!.rows.push({ item_id: item.id, pattern: 'straight', written_key: storedKey(cycleKey(concertNameFor('G')!)), best_bpm: 90, reached_target: false, updated_at: isoDaysAgo(1) });
  const before = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(before.cards.length, 2);

  const round = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&mode=practice&section=notation&count=10`)));
  assert.equal(round.status, 200);
  assert.equal(round.cards.length, 10);
  assert.ok((round.cards as QuizCard[]).every(c => c.section === 'notation'));
  for (const c of round.cards as QuizCard[]) {
    await quizRoute.POST(req('/api/quiz', 'POST', { key: c.key, right: c.key.length % 2 === 0, today: T, practice: true }));
  }
  const saved = db.quiz_cards!.rows as QuizRow[];
  assert.equal(saved.length, 10);
  assert.ok(saved.every(r => r.last_seen_on === null && r.introduced_on === null), 'not counted as today\'s set');
  assert.ok(saved.every(r => r.due_on > T), 'spacing moved');

  const after = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(after.done, false);
  assert.equal(after.answeredToday, 0);
  assert.ok(after.cards.length >= 2);

  const ov = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&overview=1`)));
  const notation = ov.stats.find((s: { section: string }) => s.section === 'notation');
  assert.equal(notation.answered7, 10);
  const rightCount = saved.filter(r => r.last_result === 'right').length;
  assert.equal(notation.accuracy7, Math.round((rightCount / 10) * 100));
  assert.equal(ov.stats.find((s: { section: string }) => s.section === 'ear').accuracy7, null);
});

test('F5 · ear cards make playable sounds', async () => {
  const cards = (await allCards()).filter(c => c.audio);
  assert.ok(cards.length > 50);
  for (const c of cards) {
    assert.ok(c.audio!.groups.length > 0 && c.audio!.step > 0, c.key);
    for (const m of c.audio!.groups.flat()) {
      assert.ok(Number.isInteger(m), `${c.key}: ${m}`);
      const f = hz(m);
      assert.ok(f >= 60 && f <= 2000, `${c.key}: ${f.toFixed(0)} Hz`);
    }
  }
  // The melody you hear is the staff you pick, a major 6th lower (concert)
  const mel = buildCard('hear:melody:major:G:1')!;
  const shown = mel.optionStaffs![mel.answer].notes;
  assert.deepEqual(
    mel.audio!.groups.map(g => g[0]),
    shown.map(n => notePosition(n).absolute + 3)
  );
  const h = buildCard('hear:hinterval:interval-P5')!;
  assert.equal(h.audio!.groups.length, 1, 'harmonic: both notes together');
  assert.equal(h.audio!.groups[0][1] - h.audio!.groups[0][0], 7);
});

test('F6 · practice rounds: due cards first, mixed spans sections, stats per section', () => {
  const rows: QuizRow[] = [
    { card_key: 'hear:scale:dorian', kind: 'hear', due_on: addDays(T, -1), interval_days: 3, ease: 2.5, last_result: 'wrong', reps: 2, lapses: 1, introduced_on: addDays(T, -4), last_seen_on: addDays(T, -4) },
    { card_key: 'keysig:D', kind: 'keysig', due_on: addDays(T, 5), interval_days: 7, ease: 2.6, last_result: 'right', reps: 3, lapses: 0, introduced_on: addDays(T, -10), last_seen_on: addDays(T, -2) },
  ];
  const ear = practiceMix({ rows, candidates: [], section: 'ear', count: 5, today: T });
  assert.equal(ear[0], 'hear:scale:dorian', 'due first');
  assert.equal(ear.length, 5);
  const mixed = practiceMix({ rows, candidates: [], section: 'mixed', count: 6, today: T });
  assert.deepEqual(new Set(mixed.map(sectionOf)), new Set(['notation', 'ear', 'sequences']));
  // A different order on another round
  assert.notDeepEqual(practiceMix({ rows, candidates: [], section: 'notation', count: 5, today: T, round: 1 }), practiceMix({ rows, candidates: [], section: 'notation', count: 5, today: T }));
  const stats = sectionStats(rows, T);
  assert.deepEqual(stats.find(s => s.section === 'ear'), { section: 'ear', due: 1, answered7: 1, accuracy7: 0 });
  assert.deepEqual(stats.find(s => s.section === 'notation'), { section: 'notation', due: 0, answered7: 1, accuracy7: 100 });
});

test('F7 · weak spots: the 3 most-missed cards, and a round of just those', async () => {
  const r = (key: string, lapses: number): QuizRow => ({ card_key: key, kind: key.split(':')[0], due_on: addDays(T, 1), interval_days: 1, ease: 2.3, last_result: 'wrong', reps: lapses + 1, lapses, introduced_on: addDays(T, -9), last_seen_on: addDays(T, -1) });
  db.quiz_cards!.rows.push(r('keysig:Ab', 2), r('hear:quality:m7b5', 4), r('note:C5', 0), r('seqp:read:backdoor-ii-v:C', 1), r('ivl:D:interval-m3:m', 3));
  const ov = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&overview=1`)));
  assert.deepEqual(ov.weak.map((w: { key: string }) => w.key), ['hear:quality:m7b5', 'ivl:D:interval-m3:m', 'keysig:Ab']);
  assert.equal(ov.weak[0].section, 'ear');
  const round = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&mode=practice&section=weak&count=5`)));
  assert.deepEqual(round.cards.map((c: QuizCard) => c.key), ['hear:quality:m7b5', 'ivl:D:interval-m3:m', 'keysig:Ab', 'seqp:read:backdoor-ii-v:C']);
});

test('F8 · streak maths: days in a row ending today or yesterday; gaps reset it; best is the longest run', () => {
  const d = (n: number) => addDays(T, -n);
  assert.deepEqual(streakOf([], T), { current: 0, best: 0, doneToday: false });
  assert.deepEqual(streakOf([d(0), d(1), d(2)], T), { current: 3, best: 3, doneToday: true });
  // Not done yet today: yesterday's run still counts (not broken until a whole day is missed)
  assert.deepEqual(streakOf([d(1), d(2)], T), { current: 2, best: 2, doneToday: false });
  // A missed day breaks it
  assert.deepEqual(streakOf([d(2), d(3), d(4)], T), { current: 0, best: 3, doneToday: false });
  assert.deepEqual(streakOf([d(0), d(2), d(3), d(4), d(5)], T), { current: 1, best: 4, doneToday: true });
  // Duplicates and future days don't count
  assert.equal(streakOf([d(0), d(0), addDays(T, 1)], T).current, 1);
  // Month and year edges, and days are local dates: 23:50 on the 31st then 00:10 on the 1st is two days
  assert.deepEqual(streakOf(['2026-12-30', '2026-12-31', '2027-01-01'], '2027-01-01'), { current: 3, best: 3, doneToday: true });
  assert.deepEqual(streakOf(['2026-02-28', '2026-03-01'], '2026-03-02'), { current: 2, best: 2, doneToday: false });
  // Across the clocks going forward (US: 8 March 2026), still one day apart
  assert.equal(streakOf(['2026-03-07', '2026-03-08', '2026-03-09'], '2026-03-09').current, 3);
});

test('F9 · finishing today\'s set records the day and returns the streak; without the table it stays hidden', async () => {
  db.quiz_days!.rows.push({ day: addDays(T, -1), cards: 5, correct: 4, completed_at: isoDaysAgo(1) }, { day: addDays(T, -2), cards: 5, correct: 5, completed_at: isoDaysAgo(2) });
  const before = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.deepEqual(before.streak, { current: 2, best: 2, doneToday: false });
  const done = await json(await quizRoute.POST(req('/api/quiz', 'POST', { finished: { cards: 5, correct: 3 }, today: T })));
  assert.equal(done.status, 200);
  assert.deepEqual(done.streak, { current: 3, best: 3, doneToday: true });
  // Once a day: another round updates the counts upward, not a second row
  await quizRoute.POST(req('/api/quiz', 'POST', { finished: { cards: 10, correct: 7 }, today: T }));
  const today = (db.quiz_days!.rows as { day: string; cards: number; correct: number }[]).filter(r => r.day === T);
  assert.equal(today.length, 1);
  assert.deepEqual([today[0].cards, today[0].correct], [10, 7]);
  // Free-practice answers never write a day
  resetAll();
  await quizRoute.POST(req('/api/quiz', 'POST', { key: 'note:C5', right: true, today: T, practice: true }));
  assert.equal(db.quiz_days!.rows.length, 0);
  // No quiz_days table: the quiz still works, no streak shown, finishing still answers 200
  resetAll({ missing: ['quiz_days'] });
  const bare = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(bare.status, 200);
  assert.equal(bare.streak, null);
  const fin = await json(await quizRoute.POST(req('/api/quiz', 'POST', { finished: { cards: 5, correct: 5 }, today: T })));
  assert.equal(fin.status, 200);
  assert.equal(fin.streak, null);
});
