// P. The Practice Log in Supabase (practice_items): add, edit, log, archive.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { itemById, practiceItem, resetAll } from './fakes';
import {
  addPracticeItem,
  addTunePrepItem,
  archivePracticeItem,
  fetchPracticeLog,
  setItemGoal,
  updatePracticeEntry,
  updatePracticeItem,
  updateSheetMusicUrl,
} from '@/lib/notion';

beforeEach(() => resetAll());

test('P1 · an added item reads back with its fields, new and unplayed', async () => {
  const id = await addPracticeItem({ topic: 'Long tones', notes: 'Low Bb', conceptId: 'major', pattern: 'straight', source: 'Teacher', tempoBpm: 72 });
  const [e] = await fetchPracticeLog();
  assert.equal(e.id, id);
  assert.deepEqual(
    [e.topic, e.notes, e.concepts, e.pattern, e.source, e.tempoBpm, e.timesPracticed, e.lastPracticed, e.tune, e.forTune],
    ['Long tones', 'Low Bb', ['major'], 'straight', 'Teacher', 72, 0, '', '', '']
  );
  assert.ok(e.createdAt);
});

test('P2 · edits, a sheet, a goal link and a logged session all land on the same row', async () => {
  const id = await addPracticeItem({ topic: 'II–V–I' });
  await updatePracticeItem(id, { notes: 'Guide tones', conceptId: null, source: 'Me' });
  await updateSheetMusicUrl(id, 'https://example.test/sheet.pdf');
  await setItemGoal(id, 'skill:ii-v-i-major');
  await updatePracticeEntry(id, { timesPracticed: 0, totalMinutes: 0 }, { minutesPracticed: 8, selfRating: 4, tempoBpm: 96, practicedAt: '2026-12-21' });
  const [e] = await fetchPracticeLog();
  assert.deepEqual(
    [e.notes, e.concepts, e.source, e.sheetMusicUrl, e.forTune, e.timesPracticed, e.totalMinutes, e.selfRating, e.lastPracticed, e.tempoBpm],
    ['Guide tones', [], 'Me', 'https://example.test/sheet.pdf', 'skill:ii-v-i-major', 1, 8, 4, '2026-12-21', 96]
  );
});

test('P3 · a tune prep item points at its tune; an item copied from Notion keeps its old id', async () => {
  await addTunePrepItem({ topic: 'G minor II–V–I – Autumn Leaves', conceptId: 'ii-v-i-minor', pattern: 'chord-tones', tuneId: 'autumn-leaves' });
  const old = practiceItem({ id: '436691c6-ef66-815e-8943-d8ef93a2101e', topic: 'Autumn Leaves', tune: 'autumn-leaves' });
  const log = await fetchPracticeLog();
  assert.equal(log.find(e => e.topic.startsWith('G minor'))!.forTune, 'autumn-leaves');
  assert.equal(log.find(e => e.id === old)!.tune, 'autumn-leaves');
});

test('P4 · deleting archives the row: gone from the log, still kept', async () => {
  const id = await addPracticeItem({ topic: 'Overtones' });
  await archivePracticeItem(id);
  assert.deepEqual(await fetchPracticeLog(), []);
  assert.ok(itemById(id)!.archived_at, 'kept, marked archived');
});

test("P5 · teacher's work can't be added from Practice items: it goes through the chat", async () => {
  const { NextRequest } = await import('next/server');
  const route = await import('@/app/api/inventory/route');
  const res = await route.POST(new NextRequest(new URL('/api/inventory', 'http://app.test'), { method: 'POST', body: JSON.stringify({ topic: 'Niehaus p.12', source: 'Teacher' }), headers: { 'content-type': 'application/json' } }));
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /Coach chat/);
  assert.deepEqual(await fetchPracticeLog(), []);
});

// ─── Your own practice, broken down in the chat ───────────────────────────────

const breakdown = { formula: '1 3 b5 6 b7', shape: 'upDown' as const, keys: ['C', 'F', 'Bb', 'Eb'], minutesPerKey: 3, howTo: ['Slowly', 'At tempo'], understood: 'The set in four keys.' };

test('P6 · a broken-down item is planned as cards per key with notation, and the keys go round', async () => {
  const { plan, logSession } = await import('./helpers');
  const id = await addPracticeItem({ topic: '1 3 b5 6 b7', source: 'Me', breakdown });
  const p = await plan();
  assert.equal(p.status, 200, p.error);
  const cards = p.items.filter(i => i.notionId.startsWith(`routine:assignment:${id}:`));
  assert.ok(cards.length >= 1 && cards.length <= 3, `cards: ${cards.length}`);
  assert.equal(cards[0].key, 'C', 'first key first');
  assert.ok(!p.items.some(i => i.notionId === id), 'the item itself became its cards');
  assert.match(cards[0].why ?? '', /Your own breakdown/);

  // Playing them counts toward the item, once, with the cards' minutes
  const r = await logSession({ items: cards.map(c => ({ id: c.notionId, minutesPracticed: 3, selfRating: 4, key: c.key })), practicedAt: '2026-12-21' });
  assert.equal(r.status, 200);
  const [e] = await fetchPracticeLog();
  assert.deepEqual([e.timesPracticed, e.totalMinutes, e.lastPracticed], [1, 3 * cards.length, '2026-12-21']);
});

test('P7 · itemShare: unplayed keys first, then the longest unplayed; never more than 3', async () => {
  const { itemShare } = await import('@/lib/itemBreakdown');
  const twelve = { ...breakdown, keys: ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#'] };
  assert.deepEqual(itemShare(twelve, [], 30, '2026-12-22').keys, ['C', 'G', 'F']);
  const plays = [{ key: 'C', day: '2026-12-20' }, { key: 'G', day: '2026-12-20' }];
  assert.deepEqual(itemShare(twelve, plays, 6, '2026-12-22').keys, ['F', 'D']);
  const all = breakdown.keys.map((key, i) => ({ key, day: `2026-12-1${i}` }));
  assert.deepEqual(itemShare(breakdown, all, 3, '2026-12-22'), { keys: ['C'], minutesEach: 3, covered: 4, total: 4, round: 2 });
});
