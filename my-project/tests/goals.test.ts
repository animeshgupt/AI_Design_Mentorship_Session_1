// A. Adding goals and B. editing them, through the same API the app's goal sheet and tiles use.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { db, notion, notionItem, resetAll, rows } from './fakes';
import { active, goals } from './helpers';
import { prepFor } from '@/lib/goalActions';
import { findTune } from '@/lib/tunesStore';
import { tunePrep } from '@/lib/tunePrep';

const created = () => notion.writes.filter(w => w.method === 'POST' && w.path === '/pages');
const tuneField = (id: string) =>
  ((notion.pages.find(p => p.id === id)?.properties.Tune as { rich_text: { plain_text: string }[] } | undefined)?.rich_text ?? [])
    .map(t => t.plain_text)
    .join('');
const pageByTopic = (topic: string) =>
  notion.pages.find(p => (p.properties.Topic as { title: { plain_text: string }[] }).title[0].plain_text === topic);

beforeEach(() => resetAll());

// ─── A. Adding goals ──────────────────────────────────────────────────────────

test('A1 · a tune, a skill and a practice item fill slots 1, 2 and 3', async () => {
  const itemId = notionItem({ topic: 'Bebop scale', concepts: ['bebop-dominant'], pattern: 'straight', source: 'Me' });
  const t = await goals.add({ tuneId: 'autumn-leaves' });
  const s = await goals.add({ conceptId: 'major', label: 'Major scale in all 12 keys' });
  const p = await goals.add({ fromItemId: itemId });
  for (const r of [t, s, p]) assert.equal(r.status, 200, JSON.stringify(r));
  const list = await goals.list();
  const slots = active(list.goals);
  assert.deepEqual(
    slots.map(g => g.kind),
    ['tune', 'skill', 'skill']
  );
  // The tune got its own practice item; the skill a Coach item on its first pattern; the item joined its goal
  const tuneItem = notion.pages.find(pg => tuneField(pg.id) === 'autumn-leaves');
  assert.ok(tuneItem, 'tune practice item created');
  const skillItem = pageByTopic('Major scale in all 12 keys')!;
  assert.equal(tuneField(skillItem.id), 'for:skill:major');
  assert.equal((skillItem.properties.Pattern as { select: { name: string } }).select.name, 'straight');
  assert.equal((skillItem.properties.Source as { select: { name: string } }).select.name, 'Coach');
  assert.match(tuneField(itemId), /^for:(skill:bebop-dominant|goal:)/);
});

test('A2 · a fourth goal waits in Up next; "make active instead of" swaps it in', async () => {
  for (const c of ['major', 'dorian', 'mixolydian']) await goals.add({ conceptId: c });
  const fourth = await goals.add({ conceptId: 'aeolian' });
  assert.equal(fourth.goal.status, 'next');
  const first = active((await goals.list()).goals)[0];
  const swapped = await goals.add({ conceptId: 'lydian', replaceId: first.id });
  assert.equal(swapped.goal.status, 'active');
  const list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === first.id)!.status, 'next');
  assert.equal(active(list).length, 3);
});

test('A3 · adding the same tune or skill again never makes a duplicate', async () => {
  const a = await goals.add({ tuneId: 'autumn-leaves' });
  const b = await goals.add({ tuneId: 'autumn-leaves' });
  const c = await goals.add({ conceptId: 'major' });
  const d = await goals.add({ conceptId: 'major', label: 'again' });
  assert.equal(a.goal.id, b.goal.id);
  assert.equal(c.goal.id, d.goal.id);
  assert.equal(rows('goals').length, 2);
  assert.equal(notion.pages.filter(p => tuneField(p.id) === 'autumn-leaves').length, 1, 'one tune item');
});

test('A4 · a tune with no chords: the goal saves, no suggestions, nothing crashes', async () => {
  const tune = await findTune('test-no-chords');
  assert.ok(tune, 'fixture tune loaded');
  assert.deepEqual(tunePrep(tune!).suggestions, []);
  const prep = await prepFor('test-no-chords');
  assert.equal(prep!.all.length, 0);
  assert.match(prep!.melody, /listen/i);
  const r = await goals.add({ tuneId: 'test-no-chords', items: [] });
  assert.equal(r.status, 200);
  const list = await goals.list();
  assert.equal(list.status, 200);
  assert.equal(list.goals[0].nextStep, 'Next: add the chords');
});

test('A5 · a practice item with history becomes a goal without a new Notion item', async () => {
  const id = notionItem({ topic: 'G major II–V–I', concepts: ['ii-v-i-major'], pattern: 'guide-tones', times: 5, rating: 4, last: '2026-12-01' });
  const before = created().length;
  const r = await goals.add({ fromItemId: id, label: 'II–V–Is' });
  assert.equal(r.status, 200);
  assert.equal(created().length, before, 'no new page');
  assert.equal(tuneField(id), 'for:skill:ii-v-i-major');
  const page = notion.pages.find(p => p.id === id)!;
  assert.equal((page.properties['Times Practiced'] as { number: number }).number, 5, 'history kept');
  assert.equal((page.properties.Pattern as { select: { name: string } }).select.name, 'guide-tones', 'pattern kept');
});

test('A6 · the coach chat sets goals through the same path (setGoal)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/app/api/chat/route.ts'), 'utf8');
  assert.match(src, /case 'set_goal'|name === 'set_goal'|set_goal/);
  assert.match(src, /await setGoal\(/);
  const data = fs.readFileSync(path.join(__dirname, '../src/components/PracticeData.tsx'), 'utf8');
  assert.match(data, /if \(changed\) listeners\.current\.forEach/, 'a reload that finds the goals changed rebuilds the plan');
});

test('A7 · ticked suggestions become Coach items with Tune "for:<tune id>"', async () => {
  const tune = (await findTune('autumn-leaves'))!;
  const picks = tunePrep(tune).suggestions.slice(0, 3);
  assert.equal(picks.length, 3);
  await goals.add({ tuneId: tune.id, items: picks.map(p => p.id) });
  for (const p of picks) {
    const page = pageByTopic(p.topic);
    assert.ok(page, `created: ${p.topic}`);
    assert.equal(tuneField(page!.id), `for:${tune.id}`);
    assert.equal((page!.properties.Source as { select: { name: string } }).select.name, 'Coach');
  }
});

// ─── B. Editing goals ─────────────────────────────────────────────────────────

async function three() {
  const ids: string[] = [];
  for (const c of ['major', 'dorian', 'mixolydian']) ids.push((await goals.add({ conceptId: c })).goal.id);
  return ids;
}

test('B1 · change the date, the label and where a skill goal finishes', async () => {
  const [id] = await three();
  assert.equal((await goals.patch({ id, targetDate: '2027-02-01', label: 'Majors' })).status, 200);
  assert.equal((await goals.patch({ id, finishPattern: 'straight' })).status, 200);
  let g = (await goals.list()).goals.find(x => x.id === id)!;
  assert.equal(g.targetDate, '2027-02-01');
  assert.equal(g.label, 'Majors');
  assert.equal(g.finishPattern, 'straight');
  assert.equal(g.progressText, '0/12 keys', 'one pattern: keys only');
  assert.equal((await goals.patch({ id, finishPattern: 'not-a-pattern' })).status, 400);
  await goals.patch({ id, finishPattern: null });
  g = (await goals.list()).goals.find(x => x.id === id)!;
  assert.equal(g.finishPattern, null);
  assert.match(g.progressText!, /^Step 1 of \d+ · 0\/12 keys$/);
});

test('B2 · swap, drag between slots, raise and lower', async () => {
  const [a, b, c] = await three();
  // Raise c to the top (the menu and a drag both send the new order)
  await goals.patch({ order: [c, a, b] });
  assert.deepEqual(active((await goals.list()).goals).map(g => g.id), [c, a, b]);
  // Lower c one place
  await goals.patch({ order: [a, c, b] });
  assert.deepEqual(active((await goals.list()).goals).map(g => g.id), [a, c, b]);
  // Drag an Up next goal onto slot 1: it takes that slot, the other goes to Up next
  const d = (await goals.add({ conceptId: 'aeolian' })).goal.id;
  await goals.patch({ id: d, action: 'activate', replaceId: a });
  const list = (await goals.list()).goals;
  assert.equal(active(list)[0].id, d);
  assert.equal(list.find(g => g.id === a)!.status, 'next');
});

test('B3 · Up next, promote, mark done, work on it again', async () => {
  const [a, b] = await three();
  const d = (await goals.add({ conceptId: 'aeolian' })).goal.id; // waits in Up next
  // Moving an active goal to Up next promotes the first waiting one
  await goals.patch({ id: a, action: 'later' });
  let list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === d)!.status, 'active');
  assert.equal(list.find(g => g.id === a)!.status, 'next');
  // Promoting from Up next when 3 are active is refused with a clear message
  const refused = await goals.patch({ id: a, action: 'activate' });
  assert.equal(refused.status, 500);
  assert.match(refused.error, /already have 3 active goals/);
  // Mark done: finished date set, the waiting goal moves up
  await goals.patch({ id: b, action: 'done' });
  list = (await goals.list()).goals;
  const done = list.find(g => g.id === b)!;
  assert.equal(done.status, 'done');
  assert.ok(done.finishedAt);
  assert.equal(list.find(g => g.id === a)!.status, 'active');
  // Work on it again: refused while all 3 slots are full, fine once one is free
  assert.equal((await goals.patch({ id: b, action: 'activate' })).status, 500);
  await goals.patch({ id: d, action: 'done' });
  assert.equal((await goals.patch({ id: b, action: 'activate' })).status, 200);
  list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === b)!.status, 'active');
  assert.equal(list.find(g => g.id === b)!.finishedAt, null);
});

test('B4 · remove from a slot and from Up next: items stay, Up next moves up', async () => {
  const [a] = await three();
  const d = (await goals.add({ conceptId: 'aeolian' })).goal.id;
  const e = (await goals.add({ conceptId: 'lydian' })).goal.id;
  const pagesBefore = notion.pages.length;
  await goals.remove(a);
  let list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === a), undefined);
  assert.equal(list.find(g => g.id === d)!.status, 'active', 'first waiting goal promoted');
  await goals.remove(e);
  list = (await goals.list()).goals;
  assert.equal(list.find(g => g.id === e), undefined);
  assert.equal(notion.pages.length, pagesBefore, 'practice items kept');
  assert.equal(notion.pages.filter(p => p.archived).length, 0);
});

test('B5 · add more suggested items from Edit, skipping ones already there', async () => {
  const tune = (await findTune('autumn-leaves'))!;
  const all = tunePrep(tune).suggestions;
  const { goal } = await goals.add({ tuneId: tune.id, items: [all[0].id] });
  const before = created().length;
  await goals.patch({ id: goal.id, addItems: [all[0].id, all[1].id] });
  assert.equal(created().length - before, 1, 'only the new one');
  assert.ok(pageByTopic(all[1].topic));
});

test('B6 · before the newer goal migrations, goals still list, save and edit', async () => {
  resetAll({ dropColumns: { goals: ['finish_pattern', 'new_keys', 'ramp_streak'] } });
  const { goal } = await goals.add({ conceptId: 'major' });
  assert.ok(goal.id);
  assert.equal((await goals.patch({ id: goal.id, targetDate: '2027-03-01' })).status, 200);
  const list = await goals.list();
  assert.equal(list.goals[0].targetDate, '2027-03-01');
  assert.equal(list.goals[0].newKeys, 2, 'ramp defaults to 2');
  const finish = await goals.patch({ id: goal.id, finishPattern: 'straight' });
  assert.equal(finish.status, 500);
  assert.match(finish.error, /20261217_goal_finish_pattern/);
  // A finish pattern on a new goal is asked for only when set
  assert.equal((await goals.add({ conceptId: 'dorian' })).status, 200);
});

test('B7 · before the goals table update itself: reading works, saving says what to run', async () => {
  resetAll({ dropColumns: { goals: ['kind', 'tune_id', 'concept_id', 'label', 'status', 'position', 'finished_at', 'finish_pattern', 'new_keys', 'ramp_streak'] } });
  db.goals!.rows.push({ id: 'old', title: '', topic_ids: ['tune:autumn-leaves'], target_date: null, created_at: new Date().toISOString() });
  const list = await goals.list();
  assert.equal(list.migrated, false);
  assert.equal(list.goals[0].kind, 'tune', 'old tune rows still read');
  const add = await goals.add({ conceptId: 'major' });
  assert.equal(add.status, 409);
  assert.equal(add.needsMigration, true);
});

test('B8 · no goals table at all: an empty list, not an error', async () => {
  resetAll({ missing: ['goals'] });
  const list = await goals.list();
  assert.equal(list.status, 200);
  assert.deepEqual(list.goals, []);
});
