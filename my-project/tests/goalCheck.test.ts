// G. The goal check before every plan, and new practice items reaching the next plan.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, itemByTune, practiceItem, resetAll } from './fakes';
import { goals, plan } from './helpers';
import { checkGoals } from '@/lib/goalCheck';
import type { StaleGoal } from '@/lib/goalCheck';
import { usualNewItemCount } from '@/lib/newItems';

beforeEach(() => resetAll());

const hourAgo = () => new Date(Date.now() - 60 * 60_000).toISOString();
/** Makes a goal an hour old, past the grace window for a just-made Notion item. */
const age = (id: string) => (db.goals!.rows.find(r => r.id === id)!.created_at = hourAgo());
/** Deletes (archives) the item whose tune field contains `ref`, as the Practice items page does. */
const archive = (ref: string) => (itemByTune(ref)!.archived_at = new Date().toISOString());
type Checked = Awaited<ReturnType<typeof plan>> & { goalCheck?: StaleGoal[] };

async function majorGoal() {
  const { goal } = await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight' });
  return goal.id as string;
}

test('G1 · a skill goal whose item was archived is left out of the plan and flagged, with "put back" offered', async () => {
  const id = await majorGoal();
  age(id);
  archive('for:skill:major');
  const p = (await plan()) as Checked;
  assert.equal(p.status, 200);
  assert.equal(p.goal, undefined, 'no session built around a dead goal');
  assert.equal(p.focusLine, null);
  assert.deepEqual(
    p.goalCheck?.map(s => [s.id, s.reason, s.canRestore]),
    [[id, 'item-gone', true]]
  );
  assert.match(p.goalCheck![0].message, /deleted or archived/);
  // Nothing was removed on its own
  assert.equal(db.goals!.rows.length, 1);
});

test('G2 · "Put item back" makes the goal plannable again', async () => {
  const id = await majorGoal();
  age(id);
  archive('for:skill:major');
  const r = await goals.patch({ id, action: 'restore' });
  assert.equal(r.status, 200);
  const p = (await plan()) as Checked;
  assert.deepEqual(p.goalCheck, []);
  assert.equal(p.goal?.title, 'Major scale in all 12 keys');
});

test('G3 · a tune goal whose tune is gone from Tunes is flagged, and only removing it is offered', async () => {
  db.goals!.rows.push({ ...db.goals!.defaults!(), kind: 'tune', tune_id: 'no-such-tune', topic_ids: [], title: '', position: 1, created_at: hourAgo() });
  const p = (await plan()) as Checked;
  assert.deepEqual(p.goalCheck?.map(s => [s.reason, s.canRestore]), [['tune-gone', false]]);
  assert.equal(p.goal, undefined);
});

test('G4 · a goal set a moment ago is not flagged while its item catches up', async () => {
  await majorGoal();
  archive('for:skill:major');
  const p = (await plan()) as Checked;
  assert.deepEqual(p.goalCheck, []);
});

test('G5 · a stale active goal does not take the focus from a live one', async () => {
  const dead = await majorGoal();
  age(dead);
  archive('for:skill:major');
  const { goal } = await goals.add({ conceptId: 'dorian', label: 'Dorian' });
  const p = (await plan()) as Checked;
  assert.equal(p.goal?.title, 'Dorian');
  assert.deepEqual(p.goalCheck?.map(s => s.id), [dead]);
  assert.ok(goal.id);
});

test('G6 · a new item (added in the chat) is in the next plan, also in a skill-goal session', async () => {
  await majorGoal();
  const added = practiceItem({ topic: 'Long tones on low Bb' });
  const p = await plan();
  const item = p.items.find(i => i.notionId === added);
  assert.ok(item, 'the new item is planned');
  assert.equal(item!.part, 'technique');
});

test('G7 · a new item is in a tune-goal session too', async () => {
  await goals.add({ tuneId: 'autumn-leaves', items: [] });
  const added = practiceItem({ topic: 'Overtones' });
  const p = await plan();
  assert.ok(p.items.some(i => i.notionId === added));
});

test('G8 · with a goal, two new items join one session; the rest wait for the next', async () => {
  await majorGoal();
  const ids = ['One', 'Two', 'Three'].map(topic => practiceItem({ topic }));
  const p = await plan();
  assert.equal(p.items.filter(i => ids.includes(i.notionId)).length, 2);
});

test('G8b · the number of new items follows the goals: none active, a goal due soon, a backlog', async () => {
  // No active goals: nothing competes for the time, so 4 are in for sure (the planner may add more)
  const five = ['A', 'B', 'C', 'D', 'E'].map(topic => practiceItem({ topic }));
  let p = await plan();
  assert.ok(p.items.filter(i => five.includes(i.notionId)).length >= 4);

  // The focus goal is due within two weeks: just 1, so the goal keeps the session
  resetAll();
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', finishPattern: 'straight', targetDate: soon });
  const three = ['A', 'B', 'C'].map(topic => practiceItem({ topic }));
  p = await plan();
  assert.equal(p.items.filter(i => three.includes(i.notionId)).length, 1);

  // Six or more waiting and no deadline: 3, to work through the backlog
  resetAll();
  await majorGoal();
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map(topic => practiceItem({ topic }));
  p = await plan();
  assert.equal(p.items.filter(i => six.includes(i.notionId)).length, 3);
});

test('G8c · usualNewItemCount never asks for more than are waiting', () => {
  const today = '2026-12-22';
  assert.equal(usualNewItemCount({ waiting: 1, activeGoals: 0, today }), 1);
  assert.equal(usualNewItemCount({ waiting: 0, activeGoals: 2, today }), 0);
  assert.equal(usualNewItemCount({ waiting: 9, activeGoals: 1, focusTargetDate: '2027-03-01', today }), 3);
  assert.equal(usualNewItemCount({ waiting: 9, activeGoals: 1, focusTargetDate: '2027-01-04', today }), 1);
});

test('G9 · an item already played is not "new"', async () => {
  await majorGoal();
  const old = practiceItem({ topic: 'Played before', times: 3, last: '2026-11-01' });
  const p = await plan();
  assert.ok(!p.items.some(i => i.notionId === old));
});

test('G10 · checkGoals leaves finished goals alone', () => {
  const g = {
    id: 'g', kind: 'skill' as const, tuneId: null, conceptId: 'major', label: 'x', status: 'done' as const, position: 0,
    targetDate: null, finishedAt: '2026-01-01', createdAt: '2026-01-01', finishPattern: null, newKeys: 2, rampStreak: 0,
  };
  assert.deepEqual(checkGoals([g], [], { tuneTitles: {} }).stale, []);
});
