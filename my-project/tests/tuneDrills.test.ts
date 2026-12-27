// A tune's drills: their order in the plan, and the one card they share on Today.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { daysAgo, items, resetAll } from './fakes';
import { goals, plan } from './helpers';
import { itemToAdjust, orderTuneDrills, planCards, splitTitle } from '@/lib/tuneDrills';
import { findTune } from '@/lib/tunesStore';
import { tunePrep } from '@/lib/tunePrep';

beforeEach(() => resetAll());

const entry = (id: string, topic: string, concept = '', forTune = '', tune = '') => ({ id, topic, concepts: concept ? [concept] : [], forTune, tune });
const log = [
  entry('tones', 'Long tones'),
  entry('minor', 'G minor II–V–I – Autumn Leaves', 'ii-v-i-minor', 'autumn-leaves'),
  entry('major', 'Bb major II–V–I – Autumn Leaves', 'ii-v-i-major', 'autumn-leaves'),
  entry('scale', 'G aeolian scale – Autumn Leaves', 'aeolian', 'autumn-leaves'),
  entry('guide', 'Guide tones (3rds and 7ths) through the changes – Autumn Leaves', 'ii-v-i-minor', 'autumn-leaves'),
  entry('licks', 'Blues licks', 'blues'),
  entry('skill', 'Major scale', 'major', 'skill:major'),
  entry('skill2', 'Major arpeggio', 'maj7', 'skill:major'),
  entry('tune', 'Autumn Leaves', '', '', 'autumn-leaves'),
];
const item = (notionId: string, minutes = 3) => ({ notionId, topic: log.find(e => e.id === notionId)!.topic, minutes, isTechnique: notionId !== 'tune' });
const ids = (list: { notionId: string }[]) => list.map(i => i.notionId);

test('a tune\'s drills sit together, scale first, then major and minor II–V–I, guide tones last', () => {
  const plan = ['guide', 'minor', 'licks', 'major', 'scale', 'tune'].map(id => item(id));
  assert.deepEqual(ids(orderTuneDrills(plan, log)), ['scale', 'major', 'minor', 'guide', 'licks', 'tune']);
});

test('anything that isn\'t a tune\'s drill stays where it was', () => {
  const plan = ['skill2', 'tones', 'skill', 'tune'].map(id => item(id));
  assert.deepEqual(orderTuneDrills(plan, log), plan);
});

test('one card for drills that follow each other, with their minutes added up', () => {
  const cards = planCards([item('scale'), item('major', 4), item('minor'), item('licks'), item('tune', 10)], log);
  assert.deepEqual(cards.map(c => [c.drillsFor, ids(c.items), c.minutes]), [
    ['Autumn Leaves', ['scale', 'major', 'minor'], 10],
    [undefined, ['licks'], 3],
    [undefined, ['tune'], 10],
  ]);
});

test('drills you moved apart, a single drill and a skill\'s items keep their own cards', () => {
  const cards = planCards([item('scale'), item('licks'), item('minor'), item('skill'), item('skill2')], log);
  assert.equal(cards.length, 5);
  assert.ok(cards.every(c => !c.drillsFor));
});

test('a drill you renamed still belongs to its tune, named by the tune\'s own item', () => {
  const own = [entry('a', 'My turnaround', '', 'autumn-leaves'), entry('b', 'My ending', '', 'autumn-leaves'), log.at(-1)!];
  const cards = planCards(own.slice(0, 2).map(e => ({ notionId: e.id, topic: e.topic, minutes: 2, isTechnique: true })), own);
  assert.deepEqual(cards.map(c => c.drillsFor), ['Autumn Leaves']);
});

test('a title splits into what to play, in the written key, and its tune', () => {
  assert.deepEqual(splitTitle('G aeolian scale – Autumn Leaves'), { what: 'E aeolian scale', tune: 'Autumn Leaves' });
  assert.deepEqual(splitTitle('Major scales – all 12 keys'), { what: 'Major scales – all 12 keys' });
});

test('a generated plan for a tune goal has its drills in that order, on one card', async () => {
  await goals.add({ tuneId: 'autumn-leaves', items: tunePrep((await findTune('autumn-leaves'))!).suggestions.slice(0, 3).map(s => s.id) });
  // Started ones: a goal's untouched drills come one session at a time
  for (const r of items()) if (String(r.tune).startsWith('for:')) Object.assign(r, { last_practiced: daysAgo(1), times_practiced: 1 });
  const p = await plan(undefined, 'coach=off');
  assert.equal(p.status, 200, p.error);
  const { log: planLog } = p as unknown as { log: typeof log };
  const drills = planCards(p.items, planLog).filter(c => c.drillsFor);
  assert.equal(drills.length, 1);
  assert.ok(drills[0].items.length >= 2);
  assert.deepEqual(orderTuneDrills(p.items, planLog), p.items, 'already in order');
});

test('minutes added to a drills card go to the shortest drill, and come off the longest', () => {
  const drills = [item('scale', 3), item('major', 3), item('minor', 4)];
  assert.equal(itemToAdjust(drills, 1), 'scale');
  assert.equal(itemToAdjust(drills, -1), 'minor');
});
