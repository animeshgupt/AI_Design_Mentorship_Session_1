// D. The adaptive coach: guardrails, the loop, falling back, overrides and the on/off setting.
// The coach's model is scripted (tests/fakes.ts → coach.script); nothing calls the real API.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { coach, db, endTurn, isoDaysAgo, maxTokens, itemIdByTune, model, practiceItem, refusal, resetAll, rows, toolUse } from './fakes';
import { goals, plan, type PlanItem } from './helpers';
import { NextRequest } from 'next/server';
import { loadCoachContext } from '@/lib/coach/decisions';
import { check, runTool, type Proposal } from '@/lib/coach/tools';
import { MAX_TURNS, runCoach } from '@/lib/coach/agent';
import { withTimeout } from '@/lib/coach/apply';
import { concertNameFor } from '@/lib/notation';
import { cycleKey, storedKey } from '@/lib/patternCoach';
import { findTune } from '@/lib/tunesStore';
import { tunePrep } from '@/lib/tunePrep';
import { ladderState, WHOLE } from '@/lib/tuneLadder';
import * as overrideRoute from '@/app/api/coach/override/route';
import * as afterRungRoute from '@/app/api/coach/after-rung/route';
import * as weeklyRoute from '@/app/api/coach/weekly/route';

beforeEach(() => resetAll());

const concert = (written: string) => cycleKey(concertNameFor(written)!);
const post = (url: string, body: object) =>
  new NextRequest(new URL(url, 'http://app.test'), { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const newCards = (items: PlanItem[]) => items.filter(i => i.part === 'new');
const writtenOf = (i: PlanItem) => / · (\S+)$/.exec(i.topic)?.[1];
const withoutCoach = <T extends { coach?: unknown }>(p: T) => {
  const copy = { ...p };
  delete copy.coach;
  return copy;
};

async function majorGoal() {
  const { goal } = await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight' });
  const item = { id: itemIdByTune('for:skill:major') };
  return { goalId: goal.id as string, itemId: item.id };
}
function key(itemId: string, written: string, best: number, learned = false, daysAgo = 1) {
  db.pattern_progress!.rows.push({ item_id: itemId, pattern: 'straight', written_key: storedKey(concert(written)), best_bpm: best, reached_target: learned, updated_at: isoDaysAgo(daysAgo) });
}
async function tuneGoalWithSteps(n: number) {
  const tune = (await findTune('autumn-leaves'))!;
  const { goal } = await goals.add({ tuneId: tune.id, items: tunePrep(tune).suggestions.slice(0, 1).map(s => s.id) });
  const steps = ladderState(tune.chordChanges, []).steps.filter(s => s.rung.id !== 'listen').slice(0, n);
  steps.forEach((s, i) => {
    const span = s.part ?? WHOLE;
    db.tune_progress!.rows.push({ tune_id: tune.id, start_bar: span.startBar, end_bar: span.endBar, rung: s.rung.id, completed_at: isoDaysAgo(n - i + 1) });
  });
  return { goalId: goal.id as string, tune, steps };
}

// ─── Guardrails ───────────────────────────────────────────────────────────────

test('D1 · keys: too many, learned, too far ahead, or not a key name are all rejected', async () => {
  const { goalId, itemId } = await majorGoal();
  key(itemId, 'C', 120, true, 3);
  const ctx = await loadCoachContext();
  const keys = (k: string[]) => check({ kind: 'keys', goalId, keys: k, reason: 'r' }, ctx, []);
  assert.match((keys(['G', 'F', 'D']) as { error: string }).error, /Pick 1 to 2 keys/, 'ramp is 2');
  assert.match((keys(['C']) as { error: string }).error, /already learned/);
  assert.match((keys(['F#']) as { error: string }).error, /too far ahead/);
  assert.match((keys(['H']) as { error: string }).error, /isn't a written key name/);
  assert.match((keys(['G', 'G']) as { error: string }).error, /twice/);
  const ok = keys(['F', 'G']);
  assert.ok(ok.ok);
  assert.deepEqual((ok as { proposal: { keys: string[] } }).proposal.keys, [concert('F'), concert('G')], 'stored as concert');
});

test('D2 · a rung never jumps two steps, and never past the 2-a-day cap', async () => {
  const { goalId } = await tuneGoalWithSteps(2);
  const ctx = await loadCoachContext();
  const rung = (action: string) => check({ kind: 'rung', goalId, action, reason: 'r' } as Proposal, ctx, []);
  assert.match((rung('skip_two') as { error: string }).error, /one step at most/);
  assert.ok(rung('repeat').ok);
  assert.ok(rung('step_back').ok);
  ctx.tunes[goalId].newToday = 2;
  assert.match((rung('advance') as { error: string }).error, /daily cap/);
});

test('D3 · tempo: more than 8 BPM from where you are is rejected', async () => {
  const { goalId, itemId } = await majorGoal();
  key(itemId, 'C', 100);
  const ctx = await loadCoachContext();
  const tempo = (bpm: number) => check({ kind: 'tempo', goalId, bpm, reason: 'r' }, ctx, []);
  assert.ok(tempo(92).ok);
  assert.ok(tempo(108).ok);
  assert.match((tempo(91) as { error: string }).error, /within 8 BPM of 100/);
  assert.match((tempo(110) as { error: string }).error, /within 8 BPM/);
});

test('D4 · goals waiting in Up next, unknown goals and long drills are rejected', async () => {
  for (const c of ['major', 'dorian', 'mixolydian']) await goals.add({ conceptId: c });
  const waiting = (await goals.add({ conceptId: 'aeolian' })).goal.id as string;
  const ctx = await loadCoachContext();
  const r = check({ kind: 'drill', goalId: waiting, title: 'x', minutes: 3, reason: 'r' }, ctx, []);
  assert.match((r as { error: string }).error, /Only active goals/);
  assert.match((check({ kind: 'focus', goalId: 'nope', part: '', reason: 'r' }, ctx, []) as { error: string }).error, /No goal/);
  const active = ctx.goals.find(g => g.status === 'active')!.id;
  assert.match((check({ kind: 'drill', goalId: active, title: 'x', minutes: 9, reason: 'r' }, ctx, []) as { error: string }).error, /1 to 5/);
  assert.match((check({ kind: 'focus', goalId: active, part: '', reason: 'x'.repeat(121) }, ctx, []) as { error: string }).error, /under 120/);
  // The coach has no tool that writes goals or items
  assert.equal(runTool('delete_goal', { goal_id: active }, ctx, []).isError, true);
});

// ─── The loop ─────────────────────────────────────────────────────────────────

test('D5 · the request: Opus 5.5, adaptive thinking, low effort, auto tools, fallbacks; thinking passed back unchanged', async () => {
  const { goalId } = await majorGoal();
  coach.script = [toolUse(['get_ladder_state', { goal_id: goalId }]), endTurn()];
  const run = await runCoach({ task: 't', ctx: await loadCoachContext(), effort: 'low' });
  assert.ok(run);
  assert.equal(coach.calls, 2);
  type Req = {
    model: string;
    thinking: unknown;
    output_config: unknown;
    tool_choice: unknown;
    betas: string[];
    fallbacks: unknown;
    tools: { strict: boolean; input_schema: { additionalProperties: boolean } }[];
    messages: { content: { type: string }[] }[];
  };
  const [first, second] = coach.requests as unknown as Req[];
  assert.equal(first.model, 'claude-opus-5-5');
  assert.deepEqual(first.thinking, { type: 'adaptive' });
  assert.deepEqual(first.output_config, { effort: 'low' });
  assert.deepEqual(first.tool_choice, { type: 'auto' });
  assert.deepEqual(first.betas, ['server-side-fallback-2026-07-01']);
  assert.equal(first.fallbacks, 'default');
  assert.ok(first.tools.every(t => t.strict && t.input_schema.additionalProperties === false));
  assert.deepEqual(second.messages[1].content[0], { type: 'thinking', thinking: '', signature: 'sig' });
  assert.equal(second.messages[2].content[0].type, 'tool_result');
});

test('D6 · the loop stops after MAX_TURNS turns', async () => {
  await majorGoal();
  coach.script = Array.from({ length: 10 }, () => toolUse(['get_goals', {}]));
  const run = await runCoach({ task: 't', ctx: await loadCoachContext(), effort: 'low' });
  assert.equal(coach.calls, MAX_TURNS);
  assert.equal(run?.turns, MAX_TURNS);
});

test('D7 · a rejected proposal goes back as an error the coach can fix', async () => {
  const { goalId } = await majorGoal();
  coach.script = [toolUse(['propose_tempo', { goal_id: goalId, bpm: 90, reason: 'Too fast.' }]), toolUse(['propose_tempo', { goal_id: goalId, bpm: 64, reason: 'Ease in.' }]), endTurn()];
  const run = await runCoach({ task: 't', ctx: await loadCoachContext(), effort: 'low' });
  const firstResult = (coach.requests[1] as { messages: { content: { is_error?: boolean; content: string }[] }[] }).messages[2].content[0];
  assert.equal(firstResult.is_error, true);
  assert.match(firstResult.content, /within 8 BPM of 60/);
  assert.deepEqual(run?.proposals.map(p => p.kind === 'tempo' && p.bpm), [64]);
});

// ─── In the plan ──────────────────────────────────────────────────────────────

test('D8 · accepted keys, tempo and a drill change the plan, are shown with reasons, and are saved', async () => {
  const { goalId, itemId } = await majorGoal();
  key(itemId, 'F', 96);
  coach.script = [
    toolUse(
      ['propose_keys', { goal_id: goalId, keys: ['F', 'C'], reason: 'F was started last time: finish it first.' }],
      ['propose_tempo', { goal_id: goalId, bpm: 90, reason: 'Start a little under your best.' }],
      ['propose_drill', { goal_id: goalId, title: 'F–Bb crossing, slowly', minutes: 3, reason: 'The Bb in F tripped you up.' }]
    ),
    endTurn('Two changes today.'),
  ];
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.deepEqual(newCards(p.items).map(writtenOf), ['F', 'C']);
  assert.equal(newCards(p.items)[0].coach?.bpm, 90);
  const drill = p.items.find(i => i.topic === 'Drill: F–Bb crossing, slowly')!;
  assert.equal(drill.part, 'technique');
  assert.equal(drill.minutes, 3);
  assert.deepEqual(p.coach!.decisions.map(d => [d.kind, d.part, d.label]), [
    ['keys', 'new', 'New keys today: F, C'],
    ['tempo', 'new', 'Start at 90 BPM'],
    ['drill', 'technique', 'Drill: F–Bb crossing, slowly, 3 min'],
  ]);
  assert.equal(rows('coach_decisions').length, 3);
  assert.equal(rows('coach_decisions')[0].point, 'pre-session');
  const total = p.items.reduce((s, i) => s + i.minutes, 0);
  assert.ok(total >= 30 && total <= 40, `total ${total}`);
});

test('D8b · the coach can change how many new items join today, within what is waiting', async () => {
  const { goalId } = await majorGoal();
  const ids = ['One', 'Two', 'Three'].map(topic => practiceItem({ topic }));
  const ctx = await loadCoachContext();
  assert.deepEqual(ctx.newItems?.map(n => n.topic), ['One', 'Two', 'Three']);
  const n = (count: number) => check({ kind: 'new_items', goalId: '', count, reason: 'r' }, ctx, []);
  assert.ok(n(3).ok);
  assert.match((check({ kind: 'new_items', goalId: '', count: 3, reason: 'r' }, { ...ctx, newItemsMax: 2 }, []) as { error: string }).error, /room for 2/);
  assert.ok(n(0).ok);
  assert.match((n(4) as { error: string }).error, /Pick 0 to 3/);
  assert.match((n(1.5) as { error: string }).error, /Pick 0 to 3/);

  coach.script = [toolUse(['propose_new_items', { count: 1, reason: 'The major scale needs the time.' }]), endTurn()];
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.equal(p.items.filter(i => ids.includes(i.notionId)).length, 1);
  assert.deepEqual(p.coach!.decisions.map(d => [d.kind, d.goalId, d.label]), [['new_items', '', '1 new item today']]);
  assert.equal(rows('coach_decisions')[0].goal_id, null);
  assert.ok(goalId);
});

test('D9 · a refusal, running out of room, an error or a slow coach: the usual plan', async () => {
  await majorGoal();
  const usual = await plan(undefined, 'coach=off');
  for (const reply of [refusal(), maxTokens()]) {
    coach.script = [reply];
    const p = await plan();
    assert.deepEqual(withoutCoach(p).items, usual.items);
    assert.equal(p.coach, null);
  }
  assert.equal(await withTimeout(new Promise(() => {}), 20), null, 'too slow: null');
  assert.equal(await withTimeout(Promise.reject(new Error('down')), 20), null, 'an error: null');
});

test('D10 · "Do it the usual way" restores that part of the plan, and the coach may not redo it today', async () => {
  const { goalId } = await majorGoal();
  const usual = await plan(undefined, 'coach=off');
  coach.script = [toolUse(['propose_keys', { goal_id: goalId, keys: ['F'], reason: 'One key today.' }]), endTurn()];
  const coached = await plan();
  assert.deepEqual(newCards(coached.items).map(writtenOf), ['F']);
  const id = coached.coach!.decisions[0].id;
  const res = await overrideRoute.POST(post('/api/coach/override', { id }));
  assert.deepEqual(await res.json(), { saved: true });
  assert.equal(rows('coach_decisions').find(r => r.id === id)!.status, 'overridden');
  // The app rebuilds with the change skipped; the coach tries again and is told no
  coach.script = [toolUse(['propose_keys', { goal_id: goalId, keys: ['F'], reason: 'One key today.' }]), endTurn()];
  const back = await plan(undefined, `skip=keys:${goalId}`);
  assert.deepEqual(newCards(back.items).map(writtenOf), newCards(usual.items).map(writtenOf));
  assert.deepEqual(back.coach!.decisions, []);
  const told = (coach.requests.at(-1) as { messages: { content: { is_error?: boolean; content: string }[] }[] }).messages[2].content[0];
  assert.match(told.content, /usual way/);
});

test('D11 · Adaptive coach off: no coach call and the same plan as the planner without a coach', async () => {
  await majorGoal();
  await goals.add({ tuneId: 'autumn-leaves', items: [] });
  const off = await plan(undefined, 'coach=off');
  assert.equal(coach.calls, 0);
  assert.equal(off.coach, undefined);
  // With the coach on but proposing nothing, the plan is the same
  const on = await plan();
  assert.ok(coach.calls >= 1);
  assert.deepEqual(withoutCoach(on), withoutCoach(off));
});

test('D12 · a tune goal: "repeat" opens the tune player on the last step and tells the planner', async () => {
  const { goalId, steps } = await tuneGoalWithSteps(3);
  coach.script = [toolUse(['propose_rung', { goal_id: goalId, action: 'repeat', reason: 'You rated it 2 yesterday.' }]), endTurn()];
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  const last = steps.at(-1)!;
  const item = p.items.find(i => i.tuneStep)!;
  assert.ok(item, 'tune item carries the step');
  assert.deepEqual(item.tuneStep, { rung: last.rung.id, part: last.part ? { startBar: last.part.startBar, endBar: last.part.endBar } : null });
  assert.match(model.lastPrompt, /today repeat .* instead of a new step/);
});

test('D13 · after two misses: one suggestion, saved only when accepted', async () => {
  const { goalId, itemId } = await majorGoal();
  key(itemId, 'C', 100);
  coach.script = [toolUse(['propose_tempo', { goal_id: goalId, bpm: 94, reason: 'Two misses: settle it a little slower.' }]), endTurn()];
  const res = await (await afterRungRoute.POST(post('/api/coach/after-rung', { itemId, rating: 2, notes: 'missed twice' }))).json();
  assert.equal(res.suggestion.label, 'Start at 94 BPM');
  assert.equal(rows('coach_decisions').length, 0, 'not saved yet');
  await afterRungRoute.POST(post('/api/coach/after-rung', { accept: res.suggestion.proposal }));
  assert.equal(rows('coach_decisions')[0].point, 'after-rung');
  // Nothing to suggest: null
  const none = await (await afterRungRoute.POST(post('/api/coach/after-rung', { itemId, rating: 2 }))).json();
  assert.equal(none.suggestion, null);
});

test('D14 · weekly review: proposals to apply or skip, at medium effort; Apply saves one', async () => {
  const { goalId } = await majorGoal();
  coach.script = [toolUse(['propose_review', { goal_id: goalId, in_days: 7, reason: 'Check the ramp after a week.' }]), endTurn('A steady week.')];
  const res = await (await weeklyRoute.POST(post('/api/coach/weekly', {}))).json();
  assert.deepEqual((coach.requests[0] as { output_config: unknown }).output_config, { effort: 'medium' });
  assert.equal(res.summary, 'A steady week.');
  assert.equal(res.proposals[0].label, 'Look back at Major scale in all 12 keys in 7 days');
  assert.equal(rows('coach_decisions').length, 0);
  await weeklyRoute.POST(post('/api/coach/weekly', { apply: res.proposals[0].proposal }));
  assert.equal(rows('coach_decisions')[0].kind, 'review');
});

test('D15 · without the coach_decisions table the coach still plans, it just keeps no history', async () => {
  resetAll({ missing: ['coach_decisions'] });
  const { goalId } = await majorGoal();
  coach.script = [toolUse(['propose_keys', { goal_id: goalId, keys: ['G'], reason: 'G first.' }]), endTurn()];
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.deepEqual(newCards(p.items).map(writtenOf), ['G']);
  const res = await (await overrideRoute.POST(post('/api/coach/override', { id: p.coach!.decisions[0].id }))).json();
  assert.deepEqual(res, { saved: false });
});
