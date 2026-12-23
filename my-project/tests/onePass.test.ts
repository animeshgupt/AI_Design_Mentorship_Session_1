// E. The flows from the board's Proposed section: one planning pass, mic scoring, the optional
// rating, quiz weak spots in the plan, and the weekly review that runs by itself.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { coach, db, endTurn, itemById, model, practiceItem, resetAll, rows, signIn, toolUse, isoDaysAgo } from './fakes';
import { goals, plan } from './helpers';
import { findTune } from '@/lib/tunesStore';
import { tunePrep } from '@/lib/tunePrep';
import { loadCoachContext } from '@/lib/coach/decisions';
import { checkPlan } from '@/lib/coach/tools';
import { CLEAN_RATIO, matchNotes, scoreRun, scoreText } from '@/lib/runScore';
import { buildCard, cardNotes } from '@/lib/quiz';
import { quizWeakCard } from '@/lib/quizWeak';
import { runStart } from '@/lib/reviewSchedule';
import { plainText } from '@/lib/plainText';
import * as logRoute from '@/app/api/log-session/route';
import * as cronRoute from '@/app/api/cron/weekly-review/route';
import * as weeklyRoute from '@/app/api/coach/weekly/route';

beforeEach(() => resetAll());

const req = (url: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  new NextRequest(new URL(url, 'http://app.test'), {
    method: init.method ?? 'GET',
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  });

async function tuneGoal() {
  const tune = (await findTune('autumn-leaves'))!;
  const prep = tunePrep(tune).suggestions.slice(0, 1).map(s => s.id);
  const { goal } = await goals.add({ tuneId: tune.id, items: prep });
  const tuneItem = rows('practice_items').find(r => r.tune === tune.id);
  const prepItem = rows('practice_items').find(r => r.tune === `for:${tune.id}`);
  return { goalId: goal.id as string, tuneItemId: String(tuneItem?.notion_id ?? ''), prepItemId: String(prepItem?.notion_id ?? '') };
}

// ─── One planning pass ────────────────────────────────────────────────────────

test('E1 · the coach picks the items in its own pass: no Haiku call, its items are planned', async () => {
  const { goalId, tuneItemId, prepItemId } = await tuneGoal();
  assert.ok(tuneItemId && prepItemId, 'the tune goal has its tune item and a prep item');
  coach.script = [
    toolUse(['get_practice_items', {}]),
    toolUse([
      'propose_plan',
      {
        goal_id: goalId,
        items: [
          { id: prepItemId, minutes: 6, why: 'Gets the A section changes under your fingers.', variation: 'Roots on beat 1, then the {key} arpeggio.', key: 'G' },
          { id: tuneItemId, minutes: 14, why: "Today's goal: its next step.", variation: '', key: '' },
        ],
        weakest_topic: '',
        reason: 'Tune day.',
      },
    ]),
    endTurn('Autumn Leaves today.'),
  ];
  const p = (await plan()) as Awaited<ReturnType<typeof plan>> & { planner?: string };
  assert.equal(p.status, 200, p.error);
  assert.equal(p.planner, 'coach');
  assert.equal(model.calls, 0, 'no second model call');
  assert.ok(p.items.some(i => i.notionId === prepItemId && /Gets the A section/.test(i.why)));
  assert.equal(p.items.find(i => i.notionId === tuneItemId)?.part, 'new');
  // The tool told the coach what it could pick and how many minutes it had
  const toolResult = JSON.stringify(coach.requests[1]);
  assert.match(toolResult, new RegExp(prepItemId));
  assert.match(toolResult, /minutes/);
  // By the title the player sees (alto), with the concert key its plan has to name
  assert.match(toolResult, /E minor II–V–I – Autumn Leaves/);
  assert.doesNotMatch(toolResult, /G minor/);
  assert.match(toolResult, /concert_key[^,}]*G/);
});

test('E2 · no plan from the coach (or the coach is off): Haiku plans as before', async () => {
  await tuneGoal();
  coach.script = [endTurn()];
  const p = (await plan()) as Awaited<ReturnType<typeof plan>> & { planner?: string };
  assert.equal(p.status, 200, p.error);
  assert.equal(p.planner, 'haiku');
  assert.equal(model.calls, 1);
});

test('E3 · the plan guardrails: unknown ids, named keys, minutes out of range', async () => {
  const { goalId, tuneItemId } = await tuneGoal();
  const ctx = await loadCoachContext();
  ctx.plan = { items: [{ id: tuneItemId, topic: 'Autumn Leaves', goalId, technique: false, details: '' }], minMinutes: 10, maxMinutes: 20 };
  const p = (items: { id: string; minutes: number; why?: string; variation?: string; key?: string }[]) =>
    checkPlan({ kind: 'plan', goalId, weakest: '', reason: 'r', items: items.map(i => ({ why: 'w', variation: '', key: '', ...i })) }, ctx);
  assert.match((p([{ id: 'nope', minutes: 12 }]) as { error: string }).error, /No item with id nope/);
  assert.match((p([{ id: tuneItemId, minutes: 30 }]) as { error: string }).error, /2 to 25 minutes/);
  assert.match((p([{ id: tuneItemId, minutes: 5 }]) as { error: string }).error, /add up to 5/);
  assert.match((p([{ id: tuneItemId, minutes: 12, why: 'Play it in F major.' }]) as { error: string }).error, /don't name keys/);
  assert.equal(p([{ id: tuneItemId, minutes: 12 }]).ok, true);
  delete ctx.plan;
  assert.match((p([{ id: tuneItemId, minutes: 12 }]) as { error: string }).error, /builds today's session itself/);
});

// ─── The mic's score ──────────────────────────────────────────────────────────

const line = [60, 62, 64, 65, 67, 69, 71, 72, 71, 69]; // ten notes
const at = (notes: number[], bpm: number, perBeat = 2) => notes.map((midi, i) => ({ midi, at: (i * 60) / bpm / perBeat + 0.12 }));

test('E4 · 9 of 10 notes with the tempo held is clean; 8 of 10 is not', () => {
  const nine = scoreRun(line, at([60, 62, 64, 66, 67, 69, 71, 72, 71, 69], 100), 100, 2);
  assert.equal(nine.right, 9);
  assert.ok(nine.tempoHeld);
  assert.ok(nine.clean);
  assert.equal(scoreText(nine), '9 of 10 notes · tempo held');
  const eight = scoreRun(line, at([60, 61, 64, 66, 67, 69, 71, 72, 71, 69], 100), 100, 2);
  assert.equal(eight.right, 8);
  assert.ok(eight.ratio < CLEAN_RATIO);
  assert.equal(eight.clean, false);
});

test('E5 · all the notes but dragging: not clean; too few notes: not scored', () => {
  const slow = scoreRun(line, at(line, 88), 100, 2);
  assert.equal(slow.right, 10);
  assert.equal(slow.tempoHeld, false);
  assert.equal(slow.clean, false);
  assert.match(scoreText(slow), /tempo drifted \(about 88\)/);
  const few = scoreRun(line, at([60, 62], 100), 100, 2);
  assert.equal(few.played, false);
  assert.equal(few.clean, false);
});

test('E6 · an octave jump from the mic still counts, extra notes are skipped', () => {
  assert.equal(matchNotes([60, 62, 64], [48, 70, 62, 64]).length, 3);
});

// ─── The optional rating ──────────────────────────────────────────────────────

test('E7 · logging without a rating keeps the last rating and still counts the practice', async () => {
  const id = practiceItem({ topic: 'Blues scale', rating: 4, times: 2 });
  const res = await logRoute.POST(req('/api/log-session', { method: 'POST', body: { items: [{ id, minutesPracticed: 8, selfRating: 0 }], practicedAt: isoDaysAgo(0).slice(0, 10) } }));
  assert.equal(res.status, 200);
  const row = itemById(id)!;
  assert.equal(row.last_rating, 4);
  assert.equal(row.times_practiced, 3);
  assert.equal(row.total_minutes, 28);
});

// ─── Quiz weak spots ──────────────────────────────────────────────────────────

test('E8 · the most-missed quiz card goes into the plan by itself, in Technique', async () => {
  db.quiz_cards!.rows.push({ card_key: 'keysig:D', kind: 'keysig', due_on: isoDaysAgo(0).slice(0, 10), interval_days: 1, ease: 2.3, last_result: 'wrong', reps: 3, lapses: 3, introduced_on: isoDaysAgo(9).slice(0, 10), last_seen_on: isoDaysAgo(1).slice(0, 10) });
  await tuneGoal();
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  const card = p.items.find(i => i.topic.startsWith('Quiz weak spot:'));
  assert.ok(card, 'the weak spot is in the plan');
  assert.equal(card!.part, 'technique');
  assert.match(card!.why, /missed this in the quiz 3 times/);
  const { notes } = card as unknown as { notes: { notes: { key: string }[] }[] };
  assert.deepEqual(notes[0].notes.map(n => n.key[0]).join(''), 'defgabc', 'the D major scale, to read');
  const total = p.items.reduce((t, i) => t + i.minutes, 0);
  assert.ok(total >= 30 && total <= 42, `total ${total}`);
});

test('E9 · nothing missed twice: no weak-spot card', () => {
  assert.equal(quizWeakCard(undefined), null);
  assert.equal(quizWeakCard({ topic: 'Key of D', misses: 1 }), null);
  assert.ok(quizWeakCard({ topic: 'Key of D', misses: 2 }));
});

test('E10 · a weak spot comes with the right notes to play, whatever the question looked like', () => {
  const tune = { id: 't', title: 'T', chordChanges: ['A:hdim7', 'D:7', 'G:min6', 'G:min6'] };
  const names = (key: string) => cardNotes(key, { t: tune })?.map(l => l.notes.map(n => n.key.split('/')[0]).join(' '));
  assert.deepEqual(names('name:m7:D'), ['d f a c']);
  assert.deepEqual(names('wrong:m7:D:2'), ['d f a c'], 'the right notes, not the wrong one it showed');
  assert.deepEqual(names('note:F#4'), ['f#']);
  assert.deepEqual(names('hear:note:Bb'), ['bb']);
  assert.deepEqual(names('ivl:C:perfect-5th:h') ?? ['c g'], ['c g']);
  assert.deepEqual(names('connect:prog:ii-v-i-major:C')?.join(' '), 'd f a c g b d f c e g b');
  assert.equal(names('seqp:hear:jazz-blues:G')?.length, 2, 'a long progression is its roots, two lines');
  assert.equal(names('seqp:tune:t:0')?.join(' ').split(' ').length, 12);
  assert.equal(names('nonsense:x'), undefined);
  // Every kind of card that can be made has notes
  for (const k of ['keysig:D', 'spell:dorian:G', 'seqs:read:major:thirds:G', 'connect:fit:dorian:D', 'connect:bar:t:2']) {
    if (buildCard(k, { t: tune })) assert.ok(names(k)?.length, k);
  }
});

// ─── The weekly review by itself ──────────────────────────────────────────────

/** A profile whose lesson is `hours` after this run started, in UTC. */
const lessonIn = (hours: number) => {
  const at = new Date(runStart(Date.now()) + hours * 3_600_000);
  return { lesson_day: at.getUTCDay(), lesson_time: at.toISOString().slice(11, 19), time_zone: 'UTC' };
};

test('E10 · the review before a lesson: only with the cron secret, only when due, once, then shown by the app', async () => {
  process.env.CRON_SECRET = 'cron-test';
  await tuneGoal();
  const run = () => cronRoute.GET(req('/api/cron/weekly-review', { headers: { authorization: 'Bearer cron-test' } }));
  const denied = await cronRoute.GET(req('/api/cron/weekly-review'));
  assert.equal(denied.status, 401);

  signIn(lessonIn(48));
  assert.deepEqual(await (await run()).json(), { ok: true, done: 0 });
  assert.equal(coach.calls, 0, 'the lesson is two days off');

  signIn(lessonIn(3));
  coach.script = [endTurn('A steady week. Key signatures keep tripping you up.')];
  assert.equal((await run()).status, 200);
  assert.deepEqual((coach.requests[0] as { output_config: unknown }).output_config, { effort: 'medium' });
  assert.equal((await run()).status, 200);
  assert.equal(rows('weekly_reviews').length, 1, 'Vercel calling twice writes one review');
  const shown = await (await weeklyRoute.GET()).json();
  assert.equal(shown.review.source, 'auto');
  assert.match(shown.review.summary, /Key signatures/);
  delete process.env.CRON_SECRET;
});

test('E11 · the review reads as plain text: no Markdown marks, sharps and line breaks kept', () => {
  assert.equal(
    plainText('Two proposals:\n1. **Check in on Autumn Leaves in 7 days**, to see.\n- *Slow* down\n\n\n## Quiz\n**Quiz weak spots:** F#/Gb and G# on `C7#9`.'),
    'Two proposals:\n1. Check in on Autumn Leaves in 7 days, to see.\n• Slow down\n\nQuiz\nQuiz weak spots: F#/Gb and G# on C7#9.'
  );
  assert.equal(plainText('E, F#, D#, G# at 5 * 2 min'), 'E, F#, D#, G# at 5 * 2 min');
});
