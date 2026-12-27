// H. Teacher's work: the coach's reading of an assignment, how it's spread to the lesson, its
// notation in written Eb, and its cards in today's plan. In-memory Supabase (tests/fakes.ts);
// the coach's model is a scripted fake.

import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { db, daysAgo, resetAll, today } from './fakes';
import { plan } from './helpers';
import * as route from '@/app/api/assignments/route';
import { setAssignmentClient } from '@/lib/assignmentCoach';
import {
  allKeys,
  assignmentCardId,
  assignmentNotation,
  cleanFormula,
  concertFromWritten,
  keyLabel,
  looksLikePracticeWork,
  nextLesson,
  normalizeDraft,
  parseCardId,
  todayShare,
  type AssignmentDraft,
} from '@/lib/assignments';
import { notePosition } from '@/lib/notation';

const ALL_KEYS = allKeys();

beforeEach(() => resetAll());
after(() => setAssignmentClient(null));

const req = (method: string, body?: unknown, query = '') =>
  new NextRequest(new URL(`/api/assignments${query}`, 'http://app.test'), {
    method,
    ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
  });
const json = async (r: Response) => ({ status: r.status, ...(await r.json()) });

const T = '2026-12-17'; // a Thursday, lesson day
const written = (keys: (string | null)[], formula: string | null = null) => keys.map(k => (k ? keyLabel(k, formula) : null));

/** What the coach answers for "1, 3, flat 5, 6, flat 7 in all scales". */
const reading = {
  title: '1 3 b5 6 b7',
  understood: 'Play 1, 3, b5, 6 and b7 from every root, in all 12 keys.',
  formula: '1 3 b5 6 b7',
  shape: 'upDown',
  allKeys: true,
  keys: [],
  split: 'spread',
  minutesPerKey: 3,
  howTo: ['Slowly, quarter notes, say each degree', 'Up and down in eighths', 'As a chord: arpeggiate it'],
  due: '2026-12-24',
  question: 'Did you mean all 12 keys, or this over every scale type?',
};

function scriptedCoach(input: Record<string, unknown>) {
  const requests: Record<string, unknown>[] = [];
  setAssignmentClient({
    beta: { messages: {
      create: async p => {
        requests.push(p as unknown as Record<string, unknown>);
        return {
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [{ type: 'tool_use', id: 'toolu_1', name: 'record_assignment', input }],
          stop_reason: 'tool_use',
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        } as never;
      },
    } },
  });
  return requests;
}

// ─── Reading it ───────────────────────────────────────────────────────────────

test('H1 · all 12 keys come out easiest first for alto, the degrees kept in order', () => {
  const d = normalizeDraft(reading, 'raw', T);
  assert.equal(d.formula, '1 3 b5 6 b7');
  assert.deepEqual(d.keys, ALL_KEYS);
  assert.deepEqual(written(d.keys.slice(0, 4)), ['C', 'G', 'F', 'D']);
  assert.equal(d.question, reading.question);
  assert.equal(d.due, '2026-12-24');
});

test('H2 · keys are read as written pitch; unknown ones dropped, none known is refused', () => {
  const d = normalizeDraft({ ...reading, allKeys: false, keys: ['Bb', 'F#', 'H'] }, 'raw', T);
  assert.deepEqual(d.keys, [concertFromWritten('Bb'), concertFromWritten('F#')]);
  assert.deepEqual(written(d.keys), ['Bb', 'F#']);
  assert.throws(() => normalizeDraft({ ...reading, allKeys: false, keys: ['H'] }, 'raw', T), /keys the app doesn't know/);
});

test('H3 · formulas: flats and sharps, commas and ♭ are fine; words or nonsense give no notation', () => {
  assert.equal(cleanFormula('1, 3, ♭5, 6, ♭7'), '1 3 b5 6 b7');
  assert.equal(cleanFormula('1 2 3 5 9 #11'), '1 2 3 5 9 #11');
  assert.equal(cleanFormula('Niehaus etude 4'), null);
  assert.equal(cleanFormula(''), null);
});

test('H4 · minutes and the lesson date are kept sensible', () => {
  // Every key every session must fit the block: 15 min over 12 keys is 1 each
  assert.equal(normalizeDraft({ ...reading, split: 'all', minutesPerKey: 5 }, 'raw', T).minutesPerKey, 1);
  assert.equal(normalizeDraft({ ...reading, minutesPerKey: 40 }, 'raw', T).minutesPerKey, 10);
  // A date in the past, or none: the next lesson (Thursday)
  assert.equal(normalizeDraft({ ...reading, due: '2026-12-01' }, 'raw', T).due, '2026-12-24');
  assert.equal(nextLesson('2026-12-16'), '2026-12-17');
  assert.equal(nextLesson('2026-12-17'), '2026-12-24');
  assert.equal(nextLesson('2026-12-19'), '2026-12-24');
  // Not about keys at all: one card a session
  const etude = normalizeDraft({ ...reading, formula: '', allKeys: false, keys: [], minutesPerKey: 8 }, 'raw', T);
  assert.deepEqual(etude.keys, []);
  assert.equal(etude.formula, null);
  assert.deepEqual(todayShare(etude, [], T).keys, [null]);
});

// ─── Spreading it to the lesson ───────────────────────────────────────────────

const draft = (p: Partial<AssignmentDraft> = {}): AssignmentDraft => ({ ...normalizeDraft(reading, 'raw', T), ...p });

test('H5 · spread: 12 keys over 7 days is 2 a day; played keys move on, missed ones roll forward', () => {
  const d = draft();
  const day1 = todayShare(d, [], T);
  assert.deepEqual(day1.keys, ALL_KEYS.slice(0, 2));
  assert.equal(day1.minutesEach, 3);
  // Played C and G yesterday: today the next two
  const plays = ALL_KEYS.slice(0, 2).map(key => ({ key, day: '2026-12-17' }));
  const day2 = todayShare(d, plays, '2026-12-18');
  assert.deepEqual(day2.keys, ALL_KEYS.slice(2, 4));
  assert.equal(day2.covered, 2);
  // Skipped three days: 10 left, but still only two you haven't played in one session
  const late = todayShare(d, plays, '2026-12-21');
  assert.deepEqual(late.keys, ALL_KEYS.slice(2, 4));
  assert.deepEqual(todayShare(d, plays, '2026-12-21', 1).keys, ALL_KEYS.slice(2, 3), 'fewer when the session has less room');
  // Today's own plays don't change today's plan
  assert.deepEqual(todayShare(d, [...plays, { key: ALL_KEYS[2], day: '2026-12-18' }], '2026-12-18').keys, day2.keys);
});

test('H6 · all done before the lesson: round again, longest unplayed first; split "all" keeps going round, 4 at a time', () => {
  const d = draft();
  const plays = ALL_KEYS.map((key, i) => ({ key, day: i < 6 ? '2026-12-18' : '2026-12-19' }));
  const again = todayShare(d, plays, '2026-12-20');
  assert.equal(again.round, 2);
  assert.equal(again.covered, 12);
  assert.deepEqual(again.keys, ALL_KEYS.slice(0, 3));
  // 8 played, 4 not: two of each, then the rest; three sessions cover all 12
  const all = draft({ split: 'all', minutesPerKey: 1 });
  const log = ALL_KEYS.slice(0, 8).map(key => ({ key, day: '2026-12-16' }));
  const sessions = ['2026-12-18', '2026-12-19', '2026-12-20'].map(day => {
    const { keys: today, minutesEach } = todayShare(all, log, day);
    assert.equal(minutesEach, 1);
    assert.ok(today.filter(k => !log.some(p => p.key === k)).length <= 2);
    log.push(...today.map(k => ({ key: k!, day })));
    return today;
  });
  assert.deepEqual(sessions.map(s => s.length), [4, 4, 4]);
  assert.equal(new Set(sessions.flat()).size, 12);
});

// ─── Notation ─────────────────────────────────────────────────────────────────

test('H7 · notation in written Eb: C, E, Gb, A, Bb up and back down; a lick as written', () => {
  const c = concertFromWritten('C')!; // concert Eb
  const n = assignmentNotation('1 3 b5 6 b7', c)!;
  const names = n.writtenLabel.split(' · ')[0];
  assert.equal(names, 'C E Gb A Bb');
  assert.equal(n.lines[0].notes.length, 9); // 5 up, 4 down
  assert.equal(n.concertLabel, ''); // never concert
  // Every key reads on the alto's staff (written Bb3 … F6)
  for (const k of ALL_KEYS) {
    for (const note of assignmentNotation('1 3 b5 6 b7', k)!.lines[0].notes) {
      const { absolute } = notePosition(note);
      assert.ok(absolute >= 3 * 12 + 10 && absolute <= 6 * 12 + 5, `${keyLabel(k, '1 3 b5 6 b7')}: ${note.key}`);
    }
  }
  const lick = assignmentNotation('1 2 3 5 3 2 1', c, 'asWritten')!;
  assert.equal(lick.lines[0].notes.length, 7);
});

test('H8 · card ids carry the assignment and key, so progress comes back from session_log', () => {
  assert.equal(assignmentCardId('abc', 'Eb'), 'routine:assignment:abc:Eb');
  assert.deepEqual(parseCardId('routine:assignment:abc:Eb'), { id: 'abc', key: 'Eb' });
  assert.deepEqual(parseCardId('routine:assignment:abc:all'), { id: 'abc', key: null });
  assert.equal(parseCardId('routine:long-tones'), null);
});

// ─── The API and today's plan ─────────────────────────────────────────────────

test('H9 · typed in, read by the coach, nothing saved until confirmed; then it is in the list', async () => {
  const requests = scriptedCoach(reading);
  const t = today();
  const r = await json(await route.POST(req('POST', { text: 'I need to practice 1, 3, flat 5, 6, and 7 flat, in all scales', today: t })));
  assert.equal(r.status, 200);
  assert.equal(r.draft.formula, '1 3 b5 6 b7');
  assert.equal(r.draft.keys.length, 12);
  assert.equal(requests.length, 1);
  assert.equal((requests[0] as { model: string }).model, 'claude-opus-5-5');
  // Opus 5.5 answers a forced tool_choice with a 400: the tool is offered, not forced
  assert.deepEqual((requests[0] as { tool_choice: unknown }).tool_choice, { type: 'auto' });
  assert.equal((requests[0] as { thinking?: { type: string } }).thinking?.type, 'adaptive');
  assert.equal(db.assignments!.rows.length, 0, 'reading it saves nothing');

  // You drop the hardest two keys and save
  const keys = r.draft.keys.slice(0, 10);
  const saved = await json(await route.POST(req('POST', { draft: { ...r.draft, keys }, today: t })));
  assert.equal(saved.status, 200);
  assert.deepEqual(db.assignments!.rows[0].keys, keys);

  const list = await json(await route.GET(req('GET', undefined, `?today=${t}`)));
  assert.equal(list.configured, true);
  assert.equal(list.assignments.length, 1);
  assert.equal(list.assignments[0].today.total, 10);
});

test('H10 · empty text is refused without calling the coach', async () => {
  const requests = scriptedCoach(reading);
  const r = await json(await route.POST(req('POST', { text: '   ' })));
  assert.equal(r.status, 400);
  assert.equal(requests.length, 0);
});

test("H11 · today's plan: one Technique card holding today's keys, notes attached; done or removed, it's gone", async () => {
  scriptedCoach(reading);
  const t = today();
  const { draft: d } = await json(await route.POST(req('POST', { text: 'x', today: t })));
  // Due in 2 days: still only 2 keys you haven't played
  await route.POST(req('POST', { draft: { ...d, due: daysAgo(-2) }, today: t }));
  const p = await plan();
  assert.equal(p.status, 200);
  const cards = p.items.filter(i => i.notionId.startsWith('routine:assignment:'));
  assert.equal(cards.length, 1, 'one card, not one per key');
  const card = cards[0] as typeof cards[0] & { assignment?: { formula: string; keys?: string[] } };
  const keys = card.assignment?.keys ?? [];
  assert.equal(keys.length, 2);
  assert.equal(card.part, 'technique');
  assert.equal(card.minutes, keys.length * 3);
  assert.ok(card.minutes <= 15);
  assert.equal(card.key, keys[0], 'starts on the first key');
  assert.match(card.why, / C G\./, 'names the keys, in written pitch');
  assert.equal(card.assignment?.formula, '1 3 b5 6 b7');
  assert.match(card.topic, /^1 3 b5 6 b7 · C, G$/);

  const id = db.assignments!.rows[0].id as string;
  await route.PATCH(req('PATCH', { id, status: 'done' }));
  assert.equal((await plan()).items.filter(i => i.notionId.startsWith('routine:assignment:')).length, 0);
  await route.DELETE(req('DELETE', { id }));
  assert.equal(db.assignments!.rows.length, 0);
});

test('H12 · without the table: the list is empty and saving names the migration', async () => {
  delete db.assignments;
  const list = await json(await route.GET(req('GET')));
  assert.equal(list.configured, false);
  const saved = await json(await route.POST(req('POST', { draft: normalizeDraft(reading, 'raw', today()), today: today() })));
  assert.equal(saved.status, 500);
  assert.match(saved.error, /20261220_assignments/);
});

test('H13 · a line as typed ("1 3b 5 7b 6 and 7b 5 3b 1 6"): flats after the number, a low 6, on the horn in every key', () => {
  assert.equal(cleanFormula('1 3b 5 7b 6 7b 5 3b 1 -6'), '1 b3 5 b7 6 b7 5 b3 1 -6');
  assert.equal(cleanFormula('1 3b 5 x'), null);
  const line = '1 b3 5 b7 6 b7 5 b3 1 -6';
  const c = assignmentNotation(line, concertFromWritten('C')!, 'asWritten')!;
  assert.equal(c.lines[0].notes.length, 10);
  // In C the low 6 (A3) is below the horn, so the whole line moves up an octave
  const abs = c.lines[0].notes.map(n => notePosition(n).absolute);
  assert.equal(abs[9], abs[0] - 3);
  for (const k of ALL_KEYS) {
    for (const note of assignmentNotation(line, k, 'asWritten')!.lines[0].notes) {
      const { absolute } = notePosition(note);
      assert.ok(absolute >= 3 * 12 + 10 && absolute <= 6 * 12 + 5, `${keyLabel(k)}: ${note.key}`);
    }
  }
});

test('H14 · the Coach chat spots practice work: degrees or a teacher, not ordinary questions', () => {
  assert.ok(looksLikePracticeWork('I need to practice 1 3b 5 7b 6 and 7b 5 3b 1 6 of all 12 keys'));
  assert.ok(looksLikePracticeWork('1, 3, flat 5, 6 and 7 flat in all scales'));
  assert.ok(looksLikePracticeWork('My teacher gave me the Niehaus etude 4 this week'));
  assert.ok(!looksLikePracticeWork('How long should I spend on long tones?'));
  assert.ok(!looksLikePracticeWork('Swap the second item for something easier'));
  assert.ok(!looksLikePracticeWork('Set Autumn Leaves as a goal for March 1'));
});

test('H11b · a key-set card is logged as one play per key, and trimmed to fit when time is short', async () => {
  const { expandKeyCard, trimKeyCard, keySetCardId, playsOf } = await import('@/lib/assignments');
  const id = keySetCardId('abc');
  const rows = expandKeyCard({ id, minutesPracticed: 10, selfRating: 4, notes: 'ok' }, ['C', 'F', 'Bb']);
  assert.deepEqual(rows.map(r => [r.id, r.key, r.minutesPracticed, r.notes]), [
    ['routine:assignment:abc:C', 'C', 3, 'ok'],
    ['routine:assignment:abc:F', 'F', 4, undefined],
    ['routine:assignment:abc:Bb', 'Bb', 3, undefined],
  ]);
  assert.deepEqual(playsOf(rows.map(r => ({ notion_id: r.id, practiced_at: '2026-12-21' })), 'abc').map(p => p.key), ['C', 'F', 'Bb']);
  // Anything else passes through untouched
  assert.deepEqual(expandKeyCard({ id: 'item-1', minutesPracticed: 5 }, undefined), [{ id: 'item-1', minutesPracticed: 5 }]);

  const card = { minutes: 12, assignment: { id: 'abc', formula: null, shape: 'up' as never, howTo: [], keys: ['C', 'G', 'F', 'D', 'Bb', 'A'] } };
  assert.deepEqual(trimKeyCard(card, 7)?.assignment.keys, ['C', 'G', 'F']);
  assert.equal(trimKeyCard(card, 7)?.minutes, 6);
  assert.equal(trimKeyCard(card, 1), null);
  assert.equal(trimKeyCard(card, 15), card);
});
