// T. "Today" is your day, not the server's. Every test pins the clock to Monday 21 Dec 2026,
// 7 PM in Chicago: already Tuesday 22 Dec in UTC, which is the day Vercel's servers are on.
// The browser's time zone reaches the API in a cookie (rememberTimeZone in src/lib/dates.ts).

import { test as nodeTest, mock } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { db, resetAll } from './fakes';
import { goals } from './helpers';
import * as briefRoute from '@/app/api/generate-brief/route';
import * as goalsRoute from '@/app/api/goals/route';
import * as logRoute from '@/app/api/session-log/route';
import * as assignmentsRoute from '@/app/api/assignments/route';
import { addDays, daysBetween, localDateKey, userDay } from '@/lib/dates';
import { keyOrder, patternSession, storedKey } from '@/lib/patternCoach';
import { ladderState, WHOLE } from '@/lib/tuneLadder';
import { pickFocusGoal, type GoalProgress } from '@/lib/goals';
import { findTune } from '@/lib/tunesStore';

const KEY_ORDER = keyOrder();

const EVENING = new Date('2026-12-22T01:00:00Z');
const CHICAGO = { today: '2026-12-21', timeZone: 'America/Chicago' };

// Pinned inside each test, not in a beforeEach: all test files run together, so a hook here would
// stop the clock for the other files too
const test = (name: string, fn: () => void | Promise<void>) =>
  nodeTest(name, async () => {
    resetAll();
    mock.timers.enable({ apis: ['Date'], now: EVENING });
    try {
      await fn();
    } finally {
      mock.timers.reset();
    }
  });

const req = (path: string, zone: string | null = 'America/Chicago', body?: unknown) =>
  new NextRequest(new URL(path, 'http://app.test'), {
    method: body ? 'POST' : 'GET',
    headers: zone ? { cookie: `time-zone=${encodeURIComponent(zone)}` } : {},
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

test('T1 · the server uses the day in your time zone', () => {
  assert.deepEqual(userDay(req('/')), CHICAGO);
  assert.equal(userDay(req('/', 'UTC')).today, '2026-12-22');
  assert.equal(userDay(req('/', 'Asia/Kolkata')).today, '2026-12-22');
  // Daytime: both agree
  assert.equal(userDay(req('/'), new Date('2026-12-21T18:00:00Z')).today, '2026-12-21');
  // Midnight in Chicago, not at 6 PM
  assert.equal(userDay(req('/'), new Date('2026-12-22T05:59:00Z')).today, '2026-12-21');
  assert.equal(userDay(req('/'), new Date('2026-12-22T06:00:00Z')).today, '2026-12-22');
});

test("T2 · no cookie, or a zone that doesn't exist: the server's own day, no error", () => {
  assert.deepEqual(userDay(req('/', null)), { today: localDateKey() });
  assert.deepEqual(userDay(req('/', 'Not/AZone')), { today: localDateKey() });
  assert.deepEqual(userDay(), { today: localDateKey() });
});

test('T3 · date sums hold across a clock change', () => {
  assert.equal(addDays('2026-03-01', 14), '2026-03-15');
  assert.equal(addDays('2026-10-25', 14), '2026-11-08');
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
  const goal = (targetDate: string) => [
    { id: 'a', status: 'active', position: 0, targetDate: null },
    { id: 'b', status: 'active', position: 1, targetDate },
  ] as unknown as GoalProgress[];
  assert.equal(pickFocusGoal(goal('2026-03-15'), '2026-03-01')?.id, 'b', 'due in exactly 14 days');
  assert.equal(pickFocusGoal(goal('2026-03-16'), '2026-03-01')?.id, 'a', 'due in 15');
});

test("T4 · an evening plan shares teacher's work over the days really left", async () => {
  db.assignments!.rows.push({
    id: 'a1', created_at: '2026-12-20T18:00:00Z', raw: 'x', title: '1 3 b5', understood: 'x', formula: '1 3 b5',
    shape: 'upDown', keys: KEY_ORDER.slice(0, 3), split: 'spread', minutes_per_key: 3, how_to: [], due: '2026-12-24', question: null, status: 'active',
  });
  const keysFor = async (zone: string) => {
    const brief = await (await briefRoute.GET(req('/api/generate-brief', zone))).json();
    return brief.items.find((i: { notionId: string }) => i.notionId.startsWith('routine:assignment:')).assignment.keys?.length ?? 1;
  };
  assert.equal(await keysFor('America/Chicago'), 1, '3 keys over 3 days');
  assert.equal(await keysFor('UTC'), 2, 'as if it were already Tuesday');
  const list = await (await assignmentsRoute.GET(req('/api/assignments'))).json();
  assert.equal(list.today, '2026-12-21');
});

test("T5 · tonight's session doesn't move the focus on to the next goal", async () => {
  await goals.add({ conceptId: 'major' });
  await goals.add({ conceptId: 'dorian' });
  const focus = async () => (await (await goalsRoute.GET(req('/api/goals'))).json()).focusId;
  const before = await focus();
  assert.ok(before);
  const item = { id: 'routine:long-tones', topic: 'Long tones', minutesPracticed: 5, selfRating: 3 };
  // No date sent: it's still logged on your day
  await logRoute.POST(req('/api/session-log', 'America/Chicago', { items: [item] }));
  assert.equal(db.session_log!.rows[0].practiced_at, '2026-12-21');
  assert.equal(await focus(), before);
});

test('T6 · keys learned this evening count as today, and are recapped from tomorrow', () => {
  const row = (updatedAt: string) => [{ itemId: 'x', pattern: 'straight', writtenKey: storedKey('C'), bestBpm: 120, reachedTarget: true, updatedAt }];
  const tonight = row('2026-12-22T00:30:00Z'); // 6:30 PM Monday
  assert.equal(patternSession(tonight, { pattern: 'straight', ...CHICAGO }).learnedToday, 1);
  assert.equal(patternSession(tonight, { pattern: 'straight', ...CHICAGO }).recap, null);
  assert.equal(patternSession(tonight, { pattern: 'straight', ...CHICAGO, today: '2026-12-22' }).recap, 'C');
});

test("T7 · a tune finished in the evening is due for review counted from that day", async () => {
  const chords = (await findTune('autumn-leaves'))!.chordChanges;
  const rows = ladderState(chords, []).steps.map(s => {
    const span = s.part ?? WHOLE;
    return { startBar: span.startBar, endBar: span.endBar, rung: s.rung.id, completedAt: '2026-12-22T00:30:00Z' };
  });
  const mine = ladderState(chords, rows, CHICAGO);
  assert.equal(mine.next, null);
  assert.ok(mine.newToday > 0);
  const utc = ladderState(chords, rows, { today: '2026-12-22', timeZone: 'UTC' });
  assert.equal(daysBetween(mine.reviewDue!, utc.reviewDue!), 1);
});
