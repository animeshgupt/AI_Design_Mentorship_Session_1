// C. Generating today's plan, for every shape of goals and progress.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db, isoDaysAgo, itemById, itemByTune, itemIdByTune, items, model, practiceItem, pastSessions, resetAll, rows, today, daysAgo } from './fakes';
import { goals, keyProgress, logSession, plan, active, type PlanItem } from './helpers';
import { findTune } from '@/lib/tunesStore';
import { ladderState, WHOLE } from '@/lib/tuneLadder';
import { concertNameFor } from '@/lib/notation';
import { cycleKey, storedKey } from '@/lib/patternCoach';
import { partOf } from '@/lib/sessionParts';
import { onGoalsChange } from '@/lib/planRules';

beforeEach(() => resetAll());

const parts = (items: PlanItem[]) => items.map(i => partOf(i));
const total = (items: PlanItem[]) => items.reduce((s, i) => s + i.minutes, 0);
/** Concert key for a written key name (C on alto = concert Eb). */
const concert = (written: string) => cycleKey(concertNameFor(written)!);

/** A skill goal on the major scale (finish after straight unless `whole`), and its practice item. */
async function majorGoal(opts: { whole?: boolean; ramp?: number } = {}) {
  const { goal } = await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys', ...(opts.whole ? {} : { finishPattern: 'straight' }) });
  if (opts.ramp) db.goals!.rows.find(r => r.id === goal.id)!.new_keys = opts.ramp;
  const item = { id: itemIdByTune('for:skill:major') };
  return { goalId: goal.id as string, itemId: item.id };
}

/** A key's progress row: learned (2 clean days), almost (clean once), or started. */
function key(itemId: string, written: string, state: 'learned' | 'almost' | 'started', daysAgo = 1, pattern = 'straight') {
  db.pattern_progress!.rows.push({
    item_id: itemId,
    pattern,
    written_key: storedKey(concert(written)),
    best_bpm: state === 'started' ? 96 : 120,
    reached_target: state === 'learned',
    updated_at: isoDaysAgo(daysAgo),
  });
}

/** A lick you're on, so today has no new one. */
const pastLick = (days = 1) =>
  db.session_log!.rows.push({ notion_id: 'routine:lick:the-lick', topic: 'The Lick', minutes_practiced: 5, self_rating: 0, practiced_at: daysAgo(days), created_at: isoDaysAgo(days), key: 'F', pattern: null });

const newCards = (items: PlanItem[]) => items.filter(i => i.part === 'new' && !i.lick);
const writtenOf = (i: PlanItem) => / · (\S+)$/.exec(i.topic)?.[1];

// ─── Starting out ─────────────────────────────────────────────────────────────

test('C1 · no goals and an empty Practice Log: a starter plan', async () => {
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.ok(p.items.length >= 2);
  assert.equal(parts(p.items)[0], 'warmup');
  assert.ok(p.items.slice(1).every(i => i.notionId.startsWith('starter:')), 'starter items only');
});

// ─── One skill goal ───────────────────────────────────────────────────────────

test('C2 · one skill goal at 0 keys: warm-up · maj7 in C, G · C and G cards · something you know', async () => {
  await majorGoal();
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.equal(model.calls, 0, 'built in code');
  assert.deepEqual(parts(p.items), ['warmup', 'technique', 'new', 'new', 'fun']);
  assert.match(p.items[1].topic, /maj7.*in C, G$/);
  assert.deepEqual(newCards(p.items).map(writtenOf), ['C', 'G']);
  assert.deepEqual(newCards(p.items).map(i => i.key), [concert('C'), concert('G')]);
  assert.match(newCards(p.items)[0].why, /2 new keys today \(ramping up\)/);
  assert.equal(p.items[4].topic, 'Fun ending: play something you know');
  assert.ok(total(p.items) >= 30 && total(p.items) <= 35, `total ${total(p.items)}`);
});

test('C3 · mid-way: almost and started keys first, a learned key due for its recap', async () => {
  const { itemId } = await majorGoal();
  key(itemId, 'C', 'learned', 2); // learned 2 days ago: due (1 day) for its first recap
  key(itemId, 'F', 'almost', 1); // clean once yesterday
  key(itemId, 'D', 'started', 1);
  const p = await plan();
  const recap = p.items.find(i => i.topic.startsWith('Recap'));
  assert.ok(recap, 'recap card');
  assert.match(recap!.topic, /in C$/);
  assert.equal(recap!.minutes, 3);
  assert.deepEqual(newCards(p.items).map(writtenOf), ['F', 'D'], 'almost, then started, before untouched G');
  assert.match(newCards(p.items)[0].why, /clean once already/);
});

test('C4 · a recap only comes back when it is due: 1, 3, 7, 21 days', async () => {
  const { itemId } = await majorGoal();
  key(itemId, 'C', 'learned', 5);
  // Recapped 1 day after learning (day -4); next due 3 days later (day -1): due today
  db.session_log!.rows.push({ notion_id: `routine:recap:${itemId}`, topic: 'Recap', minutes_practiced: 3, self_rating: 4, practiced_at: daysAgo(4), created_at: isoDaysAgo(4), key: concert('C'), pattern: 'straight' });
  assert.ok((await plan()).items.some(i => i.topic.startsWith('Recap')), 'due after 3 days');
  // Recapped again yesterday: next due in 7 days, so no recap today
  db.session_log!.rows.push({ notion_id: `routine:recap:${itemId}`, topic: 'Recap', minutes_practiced: 3, self_rating: 4, practiced_at: daysAgo(1), created_at: isoDaysAgo(1), key: concert('C'), pattern: 'straight' });
  assert.ok(!(await plan()).items.some(i => i.topic.startsWith('Recap')), 'not due yet');
});

test('C5 · the ramp: 3 and 4 new keys, and the daily cap', async () => {
  const { goalId, itemId } = await majorGoal({ ramp: 3 });
  assert.deepEqual(newCards((await plan()).items).map(writtenOf), ['C', 'G', 'F']);
  db.goals!.rows.find(r => r.id === goalId)!.new_keys = 4;
  const four = newCards((await plan()).items);
  assert.deepEqual(four.map(writtenOf), ['C', 'G', 'F', 'D']);
  assert.ok(four.every(c => c.minutes >= 4));
  assert.match(four[0].why, /4 new keys today\b(?! \(ramping)/);
  // Two keys already learned today: the daily cap of 4 leaves 2
  key(itemId, 'C', 'learned', 0);
  key(itemId, 'G', 'learned', 0);
  assert.equal(newCards((await plan()).items).length, 2);
});

test('C6 · logging: two good sessions raise the ramp; a bad rating drops it and resets that key', async () => {
  const { goalId, itemId } = await majorGoal();
  const session = async (rating: number) => {
    const p = await plan();
    const cards = newCards(p.items);
    for (const c of cards) {
      // Played clean at target today
      await keyProgress({ itemId, pattern: 'straight', writtenKey: storedKey(c.key!), bestBpm: 120, reachedTarget: false });
    }
    return logSession({
      items: cards.map(c => ({ id: c.notionId, minutesPracticed: c.minutes, selfRating: rating, key: c.key, pattern: 'straight' })),
      practicedAt: today(),
    });
  };
  const ramp = () => db.goals!.rows.find(r => r.id === goalId)!.new_keys;
  await session(4);
  assert.equal(ramp(), 2, 'one good session: not yet');
  await session(4);
  assert.equal(ramp(), 3, 'two in a row: 3 keys');
  // A bad rating: down one, and that key goes back to "not yet"
  const p = await plan();
  const first = newCards(p.items)[0];
  await keyProgress({ itemId, pattern: 'straight', writtenKey: storedKey(first.key!), bestBpm: 120, reachedTarget: false });
  await logSession({ items: [{ id: first.notionId, minutesPracticed: 8, selfRating: 2, key: first.key, pattern: 'straight' }], practicedAt: today() });
  assert.equal(ramp(), 2);
  const row = rows('pattern_progress').find(r => r.written_key === storedKey(first.key!))!;
  assert.ok((row.best_bpm as number) < 120 && !row.reached_target, 'key reset');
});

test('C7 · two-day rule: clean once is "almost"; clean on a second day is learned', async () => {
  const { itemId } = await majorGoal();
  key(itemId, 'C', 'almost', 1);
  const p = await plan();
  assert.equal(writtenOf(newCards(p.items)[0]), 'C', 'almost key comes back first');
  const list = await goals.list();
  assert.equal(list.goals[0].progressText, '0/12 keys', 'almost is not learned');
});

// ─── Finishing a goal ─────────────────────────────────────────────────────────

test('C8 · finish after straight: the 12th learned key completes the goal, the next is only suggested', async () => {
  const { goalId, itemId } = await majorGoal();
  const waiting = (await goals.add({ conceptId: 'dorian' })).goal.id;
  await goals.add({ conceptId: 'mixolydian' });
  await goals.add({ conceptId: 'aeolian' }); // waits in Up next
  const written = ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db'];
  for (const w of written) key(itemId, w, 'learned', 3);
  const before = rows('goals').length;
  const r = await keyProgress({ itemId, pattern: 'straight', writtenKey: storedKey(concert('F#')), bestBpm: 120, reachedTarget: true });
  assert.equal(r.status, 200);
  assert.ok(r.finished, 'goal finished');
  assert.equal(r.finished.next.pattern, 'thirds');
  const list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === goalId)!.status, 'done');
  assert.equal(rows('goals').length, before, 'next goal not added');
  assert.equal(active(list).length, 3, 'Up next moved into the free slot');
  assert.ok(list.find(g => g.id === waiting));
  // Logging the session doesn't move the item on to 3rds
  await logSession({ items: [{ id: itemId, minutesPracticed: 9, selfRating: 4, key: concert('F#'), pattern: 'straight' }], practicedAt: today() });
  assert.equal(itemById(itemId)!.pattern, 'straight');
});

test('C9 · whole ladder: 12 learned keys move the item up to 3rds when logged', async () => {
  const { itemId } = await majorGoal({ whole: true });
  for (const w of ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#']) key(itemId, w, 'learned', 2);
  const r = await logSession({ items: [{ id: itemId, minutesPracticed: 9, selfRating: 4, key: concert('C'), pattern: 'straight' }], practicedAt: today() });
  assert.equal(r.advancedPatterns?.[0]?.to, 'In 3rds');
});

// ─── Tune goals ───────────────────────────────────────────────────────────────

async function tuneGoal(id = 'autumn-leaves', picks = 2) {
  const tune = (await findTune(id))!;
  const { tunePrep } = await import('@/lib/tunePrep');
  const picked = tunePrep(tune).suggestions.slice(0, picks).map(s => s.id);
  const { goal } = await goals.add({ tuneId: id, items: picked });
  return { tune, goalId: goal.id as string, tuneItemId: String(items().find(r => r.tune === id)!.notion_id) };
}

function tuneSteps(tuneId: string, chords: string[], n: number, daysAgoDone = 1) {
  const steps = ladderState(chords, []).steps.filter(s => s.rung.id !== 'listen').slice(0, n);
  for (const s of steps) {
    const span = s.part ?? WHOLE;
    db.tune_progress!.rows.push({ tune_id: tuneId, start_bar: span.startBar, end_bar: span.endBar, rung: s.rung.id, completed_at: isoDaysAgo(daysAgoDone) });
  }
}

test('C10 · tune goal at the start: listening is homework, the tune is New, its prep items are Technique', async () => {
  const { tuneItemId } = await tuneGoal();
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  const main = p.items.find(i => i.notionId === tuneItemId)!;
  assert.equal(partOf(main), 'new');
  assert.ok(main.minutes >= 10);
  const line = model.lastPrompt.split('\n').find(l => l.startsWith(`- id: ${tuneItemId} `))!;
  assert.match(line, /learning ladder: new step today/);
  assert.doesNotMatch(line, /short recap/, 'nothing to recap yet');
  assert.ok(p.items.filter(i => partOf(i) === 'technique').length >= 1);
  assert.equal(parts(p.items).at(-1), 'fun');
  assert.match(p.items.at(-1)!.topic, /something you know/);
  assert.ok(!p.items.some(i => i.lick), 'a first drill comes before a first lick');
});

test('C11 · tune goal mid-ladder: one new step plus a recap of the last', async () => {
  const { tune } = await tuneGoal();
  tuneSteps(tune.id, tune.chordChanges, 3);
  await plan();
  assert.match(model.lastPrompt, /new step today .*; short recap of .*\(3 of \d+ steps done\)/);
});

test('C12 · a finished tune due for review takes the fun ending', async () => {
  const other = (await findTune('all-the-things-you-are'))!;
  practiceItem({ topic: other.title, tune: other.id, source: 'Me' });
  tuneSteps(other.id, other.chordChanges, 999, 10); // every step, 10 days ago: first review (3 days) due
  await tuneGoal();
  const p = await plan();
  assert.match(p.items.at(-1)!.topic, /^Review: All the Things You Are/);
});

test('C13 · a tune goal with no chords still plans', async () => {
  await tuneGoal('test-no-chords', 0);
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.ok(p.items.some(i => i.topic === 'Test Tune Without Chords' && partOf(i) === 'new'));
});

// ─── How much a session holds ─────────────────────────────────────────────────

test('C20 · a full day: 35 minutes, one new drill key, two new keys of teacher\'s work, the tune before it, an ending you know', async () => {
  const { tune, tuneItemId } = await tuneGoal('autumn-leaves', 3);
  tuneSteps(tune.id, tune.chordChanges, 1);
  // Three drills, each played in the tune's key only
  const drills = items().filter(r => r.tune === `for:${tune.id}`);
  assert.equal(drills.length, 3);
  const played = (id: string, k: string | null, pattern: string | null, days = 2) =>
    db.session_log!.rows.push({ notion_id: id, topic: 'x', minutes_practiced: 3, self_rating: 3, practiced_at: daysAgo(days), created_at: isoDaysAgo(days), key: k, pattern });
  const first = (await plan()).items;
  for (const d of drills) {
    Object.assign(d, { last_practiced: daysAgo(2), times_practiced: 1, last_rating: 3 });
    played(String(d.notion_id), String(d.topic).split(' ')[0], String(d.pattern));
  }
  assert.equal(first.filter(i => drills.some(d => d.notion_id === i.notionId)).length, 1, 'day one starts one drill, not three');
  const twelve = ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#'].map(concert);
  db.assignments!.rows.push({
    id: 'a1', created_at: isoDaysAgo(9), raw: 'x', title: '1 b3 5', understood: 'x', formula: '1 b3 5', shape: 'upDown',
    keys: twelve, split: 'all', minutes_per_key: 1, how_to: [], due: daysAgo(2), question: null, status: 'active',
  });
  twelve.slice(0, 8).forEach(k => played(`routine:assignment:a1:${k}`, k, null));
  db.quiz_cards!.rows.push({ card_key: 'keysig:D', kind: 'keysig', due_on: today(), interval_days: 1, ease: 2.3, last_result: 'wrong', reps: 3, lapses: 3, introduced_on: daysAgo(9), last_seen_on: daysAgo(1) });
  pastLick();

  type Full = PlanItem & { todayKeys?: string[]; assignment?: { keys?: string[] } };
  const check = (p: { items: PlanItem[] }, most = 35) => {
    assert.ok(total(p.items) <= most && total(p.items) >= most - 5, `total ${total(p.items)}`);
    const plan = p.items as Full[];
    const newKeys = plan.flatMap(i => {
      const d = drills.find(r => r.notion_id === i.notionId);
      return d ? i.todayKeys!.filter(k => k !== cycleKey(String(d.topic).split(' ')[0])) : [];
    });
    const teacher = plan.find(i => i.assignment)!;
    assert.equal(teacher.assignment!.keys!.length, 4);
    assert.equal(teacher.assignment!.keys!.filter(k => twelve.indexOf(k) >= 8).length, 2);
    assert.ok(plan.findIndex(i => i.notionId === tuneItemId) < plan.indexOf(teacher), 'the tune first');
    assert.ok(!plan.some(i => i.topic.startsWith('Quiz weak spot')), 'no room for the quiz');
    return newKeys.length;
  };
  let p = await plan();
  assert.equal(p.status, 200, p.error);
  assert.equal(check(p), 1, 'one new key across the drills');
  assert.deepEqual([p.items.at(-1)!.lick?.id, p.items.at(-1)!.part], ['the-lick', 'fun']);

  // The lick has had its three sessions: the next one takes the new key's place, before the tune.
  // It's the day's fun part, so nothing is added at the end and the session is 5 minutes shorter
  pastLick(2);
  pastLick(3);
  p = await plan();
  assert.equal(check(p, 30), 0);
  const lick = p.items.findIndex(i => i.lick && i.part === 'new');
  assert.ok(lick > 0 && lick < p.items.findIndex(i => i.notionId === tuneItemId));
  assert.notEqual(p.items[lick].lick!.id, 'the-lick');
  assert.ok(p.items.every(i => i.minutes >= 3), 'fewer drills, not shorter ones');
  assert.ok(!p.items.some(i => partOf(i) === 'fun'), 'no fun ending');
});

test('C22 · a skill goal: no fun ending on the day a new lick comes', async () => {
  const { itemId } = await majorGoal();
  key(itemId, 'C', 'learned', 3);
  Object.assign(items().find(r => r.notion_id === itemId)!, { last_practiced: daysAgo(3), times_practiced: 1 });
  let p = await plan();
  assert.ok(p.items.some(i => i.lick && i.part === 'new'));
  assert.ok(!p.items.some(i => partOf(i) === 'fun'));
  pastLick();
  p = await plan();
  assert.deepEqual([p.items.at(-1)!.lick?.id, p.items.at(-1)!.part], ['the-lick', 'fun']);
});

test('C21 · an added item waits its turn with the rest: teacher\'s work brings one new key, no new lick', async () => {
  await tuneGoal();
  for (const r of items()) Object.assign(r, { last_practiced: daysAgo(2), times_practiced: 1 });
  const added = practiceItem({ topic: 'Overtones on low Bb' });
  db.assignments!.rows.push({
    id: 'a1', created_at: isoDaysAgo(9), raw: 'x', title: '1 b3 5', understood: 'x', formula: '1 b3 5', shape: 'upDown',
    keys: ['C', 'F', 'G', 'D', 'A'], split: 'all', minutes_per_key: 1, how_to: [], due: daysAgo(2), question: null, status: 'active',
  });
  const p = await plan();
  assert.ok(p.items.some(i => i.notionId === added));
  assert.ok(!p.items.some(i => i.lick));
  assert.match(p.items.find(i => i.notionId.startsWith('routine:assignment:a1'))!.topic, /^1 b3 5 · A$/);
  assert.ok(total(p.items) <= 35, `total ${total(p.items)}`);
});

// ─── Several goals ────────────────────────────────────────────────────────────

test('C14 · 2 goals: focus line, a first look for the new tune, total in budget', async () => {
  await majorGoal();
  await tuneGoal();
  const p = await plan();
  assert.deepEqual(p.focusLine, { focus: 'Major scale in all 12 keys', slot: 1, next: 'Autumn Leaves', then: null });
  const look = p.items.find(i => i.topic === 'First look: Autumn Leaves');
  assert.ok(look, 'first look card');
  assert.equal(partOf(look!), 'technique');
  assert.ok(total(p.items) >= 30 && total(p.items) <= 35, `total ${total(p.items)}`);
});

test('C15 · 3 goals: recaps for goals with learned keys, first looks for new ones', async () => {
  await majorGoal();
  const { goal: dorian } = await goals.add({ conceptId: 'dorian' });
  const dorianItem = itemIdByTune('for:skill:dorian');
  key(dorianItem, 'C', 'learned', 3);
  await tuneGoal();
  const p = await plan();
  assert.ok(p.items.some(i => /^Recap: Dorian.*in C$/.test(i.topic) && i.minutes === 2), 'recap for dorian');
  assert.ok(p.items.some(i => i.topic === 'First look: Autumn Leaves'));
  assert.ok(total(p.items) >= 30 && total(p.items) <= 35, `total ${total(p.items)}`);
  assert.ok(dorian.id);
});

test('C16 · rotation 1, 2, 1, 3 over 8 sessions; a goal due within 14 days goes first', async () => {
  await majorGoal();
  await goals.add({ conceptId: 'dorian', label: 'Dorian' });
  await goals.add({ conceptId: 'mixolydian', label: 'Mixolydian' });
  const focus: string[] = [];
  for (let n = 0; n < 8; n++) {
    resetSessions(n);
    focus.push((await plan()).focusLine!.focus);
  }
  assert.deepEqual(focus, [
    'Major scale in all 12 keys', 'Dorian', 'Major scale in all 12 keys', 'Mixolydian',
    'Major scale in all 12 keys', 'Dorian', 'Major scale in all 12 keys', 'Mixolydian',
  ]);
  const mixo = rows('goals').find(r => r.label === 'Mixolydian')!;
  mixo.target_date = daysAgo(-10);
  resetSessions(0);
  assert.equal((await plan()).focusLine!.focus, 'Mixolydian');
});

function resetSessions(n: number) {
  db.session_log!.rows = db.session_log!.rows.filter(r => r.notion_id !== 'routine:long-tones');
  pastSessions(n);
}

test('C17 · items from removed or waiting goals never appear; one teacher item at most', async () => {
  const stale = practiceItem({ topic: 'E aeolian scale – Autumn Leaves', concepts: ['aeolian'], pattern: 'straight', tune: 'for:autumn-leaves', source: 'Coach' });
  const t1 = practiceItem({ topic: 'Teacher etude 1', source: 'Teacher', last: '2026-11-01', times: 2 });
  const t2 = practiceItem({ topic: 'Teacher etude 2', source: 'Teacher', last: '2026-12-01', times: 2 });
  await tuneGoal('all-the-things-you-are');
  model.extraIds = [stale, t2]; // the model tries to plan them anyway
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  const ids = p.items.map(i => i.notionId);
  assert.ok(!ids.includes(stale), 'stale Autumn Leaves item dropped');
  assert.ok(!model.lastPrompt.includes(stale), 'not even offered to the model');
  assert.ok(ids.includes(t1), 'the least recently played teacher item');
  assert.ok(!ids.includes(t2), 'only one teacher item');
});

test('C18 · "Weakest" only when it is the lowest of at least two rated items', async () => {
  const { tune } = await tuneGoal();
  let p = await plan();
  assert.equal(p.weakestTopic, undefined, 'nothing rated');
  for (const r of items()) Object.assign(r, { last_practiced: daysAgo(2), times_practiced: 1 });
  pastLick();
  for (const r of items()) r.last_rating = String(r.tune).includes(`for:${tune.id}`) ? 2 : 4;
  p = await plan();
  assert.ok(p.weakestTopic && /Autumn Leaves/.test(p.weakestTopic));
});

// ─── The app's reaction to goal changes ───────────────────────────────────────

test('C19 · goals change: rebuild, unless the plan was edited or a session is under way', () => {
  const base = { onPlan: true, loggedToday: false, hasPlan: true, edited: false, sessionInProgress: false };
  assert.equal(onGoalsChange(base), 'rebuild');
  assert.equal(onGoalsChange({ ...base, edited: true }), 'ask');
  assert.equal(onGoalsChange({ ...base, sessionInProgress: true }), 'ask');
  assert.equal(onGoalsChange({ ...base, onPlan: false }), 'ignore');
  assert.equal(onGoalsChange({ ...base, loggedToday: true, hasPlan: false }), 'ignore');
});
