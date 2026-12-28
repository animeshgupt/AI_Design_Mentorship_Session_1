// E. Session notes the coach can read, and the daily quiz.
// In-memory Supabase, Notion and a scripted coach (tests/fakes.ts); nothing real is touched.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { coach, db, daysAgo, endTurn, isoDaysAgo, itemIdByTune, resetAll, rows, today, toolUse } from './fakes';
import { goals } from './helpers';
import * as sessionLogRoute from '@/app/api/session-log/route';
import * as quizRoute from '@/app/api/quiz/route';
import * as weeklyRoute from '@/app/api/coach/weekly/route';
import { loadCoachContext } from '@/lib/coach/decisions';
import { runTool } from '@/lib/coach/tools';
import { addDays, afterAnswer, buildCard, candidateKeys, dailyMix, generalKeys, INTERVALS, tileCard, type QuizRow } from '@/lib/quiz';
import { concertNameFor } from '@/lib/notation';
import { cycleKey, storedKey } from '@/lib/patternCoach';
import { writtenChord } from '@/lib/chords';
import { findTune } from '@/lib/tunesStore';
import { player, setPlayer } from '@/lib/player';

beforeEach(() => resetAll());

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'http://app.test'), { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });
const json = async (r: Response) => ({ status: r.status, ...(await r.json()) });
const T = today();

async function majorGoal() {
  const { goal } = await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight' });
  const item = { id: itemIdByTune('for:skill:major') };
  return { goalId: goal.id as string, itemId: item.id };
}
function practisedKey(itemId: string, written: string, daysAgoN = 1) {
  db.pattern_progress!.rows.push({ item_id: itemId, pattern: 'straight', written_key: storedKey(cycleKey(concertNameFor(written)!)), best_bpm: 90, reached_target: false, updated_at: isoDaysAgo(daysAgoN) });
}
const row = (key: string, f: Partial<QuizRow> = {}): QuizRow => ({
  card_key: key,
  kind: key.split(':')[0],
  due_on: T,
  interval_days: 1,
  ease: 2.5,
  last_result: 'right',
  reps: 1,
  lapses: 0,
  introduced_on: daysAgo(5),
  last_seen_on: daysAgo(1),
  ...f,
});

// ─── Session notes ────────────────────────────────────────────────────────────

test('E1 · a note is saved with the item (one line, 200 characters at most); no note is fine', async () => {
  const long = `fingers   tripped\non the break ${'x'.repeat(300)}`;
  const res = await sessionLogRoute.POST(
    req('/api/session-log', 'POST', {
      practicedAt: T,
      items: [
        { id: 'a', topic: 'Major · F#', minutesPracticed: 5, selfRating: 2, notes: long },
        { id: 'b', topic: 'Long tones', minutesPracticed: 5, selfRating: 4 },
      ],
    })
  );
  assert.equal(res.status, 200);
  const [a, b] = rows('session_log');
  assert.equal((a.notes as string).length, 200);
  assert.match(a.notes as string, /^fingers tripped on the break x/);
  assert.equal(b.notes, null);
});

test('E2 · before the notes column exists, the session still saves (without the note)', async () => {
  resetAll({ dropColumns: { session_log: ['notes'] } });
  const res = await sessionLogRoute.POST(req('/api/session-log', 'POST', { practicedAt: T, items: [{ id: 'a', topic: 'Major · F#', minutesPracticed: 5, selfRating: 2, notes: 'rushed' }] }));
  assert.equal(res.status, 200);
  assert.equal(rows('session_log').length, 1);
  assert.equal(rows('session_log')[0].notes, undefined);
});

test('E3 · the coach reads notes from the last 14 days', async () => {
  await majorGoal();
  db.session_log!.rows.push(
    { notion_id: 'a', topic: 'Major · F#', minutes_practiced: 5, self_rating: 2, practiced_at: daysAgo(2), created_at: isoDaysAgo(2), key: 'A', pattern: 'straight', notes: 'fingers tripped on the break' },
    { notion_id: 'a', topic: 'Major · F#', minutes_practiced: 5, self_rating: 3, practiced_at: daysAgo(20), created_at: isoDaysAgo(20), key: 'A', pattern: 'straight', notes: 'old note' },
    { notion_id: 'b', topic: 'Long tones', minutes_practiced: 5, self_rating: 4, practiced_at: daysAgo(1), created_at: isoDaysAgo(1), key: null, pattern: null, notes: null }
  );
  const ctx = await loadCoachContext();
  const sessions = JSON.parse(runTool('get_recent_sessions', { days: 30 }, ctx, []).content) as { note?: string; item: string }[];
  assert.deepEqual(sessions.filter(s => s.note).map(s => s.note), ['fingers tripped on the break']);
  assert.equal(sessions.length, 3, 'older sessions still listed, just without their notes');
});

test('E4 · the coach is told to cite notes, and the weekly review reads quiz weak spots', async () => {
  const { goalId } = await majorGoal();
  db.quiz_cards!.rows.push(row('spell:major:F#', { lapses: 3, last_result: 'wrong' }), row('spell:major:G', { lapses: 1 }));
  coach.script = [
    toolUse(['get_quiz_weak_spots', {}]),
    toolUse(['propose_drill', { goal_id: goalId, title: 'Spell F# major, slowly', minutes: 2, reason: 'Missed "Spell F# major" 3 times in the quiz.' }]),
    endTurn('Quiz weak spot: F# major.'),
  ];
  const res = await json(await weeklyRoute.POST(req('/api/coach/weekly', 'POST', {})));
  const first = coach.requests[0] as { system: string; tools: { name: string }[] };
  assert.match(first.system, /session notes/);
  assert.ok(first.tools.some(t => t.name === 'get_quiz_weak_spots'));
  const weak = (coach.requests[1] as { messages: { content: { content: string }[] }[] }).messages[2].content[0].content;
  assert.deepEqual(JSON.parse(weak), [{ topic: 'Spell F# Major (Ionian)', misses: 3 }]);
  assert.equal(res.proposals[0].kind, 'drill');
  assert.equal(res.proposals[0].proposal.minutes, 2);
});

// ─── Quiz cards ───────────────────────────────────────────────────────────────

test('E5 · cards use written pitch for alto, never the concert names', async () => {
  const g = buildCard('spell:major:G')!; // concert Bb major
  assert.equal(g.options[g.answer], 'G A B C D E F#');
  assert.ok(!g.prompt.includes('Bb'));
  const prog = buildCard('connect:prog:ii-v-i-major:C')!; // concert Eb
  assert.equal(prog.options[prog.answer], 'Dm7 · G7 · Cmaj7');
  const tune = (await findTune('autumn-leaves'))!;
  const tunes = { [tune.id]: { id: tune.id, title: tune.title, chordChanges: tune.chordChanges } };
  const bar = buildCard(`connect:bar:${tune.id}:1`, tunes)!;
  const harte = tune.chordChanges[0].split(/\s+/)[0];
  const written = writtenChord(harte)!.symbol;
  const concertRoot = harte.split(':')[0];
  assert.ok(bar.prompt.includes(written), bar.prompt);
  assert.ok(!bar.options.some(o => o.startsWith(`${concertRoot} `)), 'no concert root in the answers');
  // Name it: the staff is written pitch (G major's F#)
  const name = buildCard('name:major:G')!;
  assert.ok(name.staff![0].notes.some(n => n.key.startsWith("f#")));
  // Every card has one right answer among distinct options
  for (const k of ['spell:dorian:D', 'name:m7:Bb', 'connect:fit:mixolydian:F', 'hear:note:F#', 'hear:cadence:ii-v-i-minor']) {
    const c = buildCard(k)!;
    assert.ok(c, k);
    assert.equal(new Set(c.options).size, c.options.length, k);
    assert.ok(c.answer >= 0 && c.answer < c.options.length, k);
  }
});

test('E6 · spacing: right moves a card up 1, 3, 7, 21, 60 days; wrong sends it back to 1', () => {
  let r: QuizRow | null = null;
  const seen: number[] = [];
  for (let i = 0; i < 6; i++) {
    r = afterAnswer(r, 'spell:major:G', true, T);
    seen.push(r.interval_days);
  }
  assert.deepEqual(seen, [...INTERVALS, 60]);
  const wrong = afterAnswer(r, 'spell:major:G', false, T);
  assert.equal(wrong.interval_days, 1);
  assert.equal(wrong.due_on, addDays(T, 1));
  assert.equal(wrong.lapses, 1);
  assert.equal(wrong.reps, 7);
  assert.ok(wrong.ease < r!.ease);
});

test('E7 · a wrong answer resets the saved card', async () => {
  db.quiz_cards!.rows.push(row('spell:major:G', { interval_days: 7, due_on: T }));
  const res = await json(await quizRoute.POST(req('/api/quiz', 'POST', { key: 'spell:major:G', right: false, today: T })));
  assert.deepEqual([res.saved, res.intervalDays, res.dueOn], [true, 1, addDays(T, 1)]);
  const saved = rows('quiz_cards').find(r => r.card_key === 'spell:major:G')!;
  assert.deepEqual([saved.interval_days, saved.lapses, saved.last_result, saved.last_seen_on], [1, 1, 'wrong', T]);
  assert.equal(rows('quiz_cards').length, 1, 'updated in place, not duplicated');
});

test('E8 · the daily mix: due cards first, 2 new a day, 5 cards; "One more round" adds more', () => {
  const candidates = ['spell:major:C', 'name:major:C', 'connect:fit:major:C', 'hear:note:A', 'spell:major:G'];
  const due = ['spell:dorian:D', 'name:dorian:D', 'spell:mixolydian:G'].map((k, i) => row(k, { due_on: daysAgo(3 - i) }));
  assert.deepEqual(dailyMix({ rows: due, candidates, today: T }), [...due.map(r => r.card_key), 'spell:major:C', 'name:major:C']);
  // Lots due: 5, no new
  const many = Array.from({ length: 9 }, (_, i) => row(`spell:major:${['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab'][i]}`));
  assert.equal(dailyMix({ rows: many, candidates: ['name:major:C'], today: T }).length, 5);
  assert.ok(!dailyMix({ rows: many, candidates: ['name:major:C'], today: T }).includes('name:major:C'));
  // Nothing due: only 2 new
  assert.deepEqual(dailyMix({ rows: [], candidates, today: T }), candidates.slice(0, 2));
  // Already answered 5 today: done; another round gives 2 more new
  const done = Array.from({ length: 5 }, (_, i) => row(`x:${i}`, { last_seen_on: T, introduced_on: T, due_on: addDays(T, 1) }));
  assert.deepEqual(dailyMix({ rows: done, candidates, today: T }), []);
  assert.equal(dailyMix({ rows: done.slice(0, 2), candidates, today: T, round: 1 }).length, 2);
  // A card answered today isn't due again today
  assert.deepEqual(dailyMix({ rows: [row('spell:major:F', { last_seen_on: T, due_on: T })], candidates: [], today: T }), []);
});

test('E9 · new cards come from active goals and this week\'s keys only', async () => {
  const { goalId, itemId } = await majorGoal();
  practisedKey(itemId, 'G', 2);
  practisedKey(itemId, 'F', 12); // older than a week
  const q = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(q.status, 200);
  const keys = (q.cards as { key: string }[]).map(c => c.key);
  // Two new cards a day, from this week's key, mixed across sections (notation, then ear)
  assert.equal(keys.length, 2);
  assert.equal(keys[0], 'spell:major:G');
  assert.match(keys[1], /^hear:note:/);
  // The same goal waiting in Up next: no cards
  db.goals!.rows.find(g => g.id === goalId)!.status = 'next';
  const none = candidateKeys({ goals: [{ id: goalId, kind: 'skill', status: 'next', conceptId: 'major', tuneId: null }], keysThisWeek: { [goalId]: ['G'] }, barsThisWeek: {}, tunes: {} });
  assert.deepEqual(none, []);
  const after = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.deepEqual(after.cards, []);
});

test('E9b · nothing played this week: the skill\'s cards start on written C, on alto and tenor', () => {
  const goal = { id: 'g', kind: 'skill' as const, status: 'active', conceptId: 'major', tuneId: null };
  try {
    for (const instrument of ['alto', 'tenor'] as const) {
      setPlayer({ ...player(), instrument });
      const keys = candidateKeys({ goals: [goal], keysThisWeek: {}, barsThisWeek: {}, tunes: {} }).filter(k => !k.startsWith('hear:note:'));
      assert.ok(keys.includes('spell:major:C'), instrument);
      assert.deepEqual(keys.filter(k => !k.split(':').includes('C')), [], instrument);
    }
  } finally {
    setPlayer(null);
  }
});

test('E9c · free practice uses the six easiest written keys, on alto and tenor', () => {
  try {
    for (const instrument of ['alto', 'tenor'] as const) {
      setPlayer({ ...player(), instrument });
      const spelled = generalKeys('notation').filter(k => k.startsWith('spell:major:')).map(k => k.split(':')[2]);
      assert.deepEqual(spelled, ['C', 'G', 'F', 'D', 'Bb', 'A'], instrument);
      const played = generalKeys('sequences').filter(k => k.startsWith('seqp:read:ii-v-i-major:')).map(k => k.split(':')[3]);
      assert.deepEqual(played, ['C', 'G', 'F', 'D', 'Bb', 'A'], instrument);
    }
  } finally {
    setPlayer(null);
  }
});

test('E10 · finishing the quiz: the tile says done; without the quiz_cards table it still runs', async () => {
  const { itemId } = await majorGoal();
  practisedKey(itemId, 'G');
  const q = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  for (const c of q.cards as { key: string }[]) await quizRoute.POST(req('/api/quiz', 'POST', { key: c.key, right: true, today: T }));
  db.quiz_cards!.rows.push(...['a', 'b', 'c'].map(k => row(`spell:dorian:${k}`, { last_seen_on: T, due_on: addDays(T, 3) })));
  const after = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(after.done, true);
  const more = await json(await quizRoute.GET(req(`/api/quiz?today=${T}&round=1`)));
  assert.ok(more.cards.length > 0, 'one more round has new cards');

  resetAll({ missing: ['quiz_cards'] });
  const { itemId: id2 } = await majorGoal();
  practisedKey(id2, 'G');
  const bare = await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)));
  assert.equal(bare.configured, false);
  assert.equal(bare.cards.length, 2);
  const saved = await json(await quizRoute.POST(req('/api/quiz', 'POST', { key: bare.cards[0].key, right: true, today: T })));
  assert.equal(saved.saved, false);
});

test("the Today tile asks the first card that fits it, short ones first", () => {
  const deck = (...keys: string[]) => keys.map(k => buildCard(k)!);
  assert.equal(tileCard(deck('ivl:C:interval-M3:m', 'hear:note:C', 'note:A4'))?.key, 'hear:note:C');
  assert.equal(tileCard(deck('seqp:read:ii-v-i-major:Eb', 'ivl:C:interval-M3:m'))?.key, 'ivl:C:interval-M3:m');
  assert.equal(tileCard(deck('spell:major:Eb'))?.key, 'spell:major:Eb');
  // Progressions and scale patterns on a staff, and answers as long as a line, need the Quiz tab
  assert.equal(tileCard(deck('seqp:read:ii-v-i-major:Eb', 'seqs:read:dorian:sequence:Eb', 'seqs:hear:aeolian:triads-on-degrees:Eb')), null);
});

test("today's quiz lists the cards answered today, right ones first", async () => {
  resetAll();
  const answer = (key: string, right: boolean, practice = false) => quizRoute.POST(req('/api/quiz', 'POST', { key, right, today: T, practice }));
  await answer('note:A4', false);
  await answer('note:C4', true);
  await answer('note:F5', true, true); // free practice isn't part of today's set
  const read = async () => (await json(await quizRoute.GET(req(`/api/quiz?today=${T}`)))).answers.map((a: { card: { key: string }; right: boolean }) => [a.card.key, a.right]);
  assert.deepEqual(await read(), [['note:C4', true], ['note:A4', false]]);
  await answer('note:A4', true, true); // gone over again
  assert.ok((await read()).every(([, right]: [string, boolean]) => right));
});
