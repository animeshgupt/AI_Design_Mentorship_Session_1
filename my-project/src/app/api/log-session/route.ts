import { NextRequest, NextResponse } from 'next/server';
import { fetchPracticeLog, updatePracticeEntry, updatePracticePattern } from '@/lib/notion';
import { fetchSessionLog } from '@/lib/sessionLog';
import { currentPattern, nextPattern, nextPatternByKeys } from '@/lib/progression';
import { fetchPatternProgress, resetKeysFrom } from '@/lib/patternProgress';
import { KEYS_TOTAL, TEMPO_STEP, cycleKey, nextRamp, patternTarget, storedKey } from '@/lib/patternCoach';
import { fetchGoals, goalItems, itemGoal, setGoalRamp } from '@/lib/goals';
import { routineId } from '@/lib/routine';
import { getPattern } from '@/lib/library';
import { parseDateKey, userDay } from '@/lib/dates';
import { isVirtualId } from '@/lib/routine';
import { parseCardId } from '@/lib/assignments';
import { withPlayer } from '@/lib/playerServer';

export type SessionItem = {
  id: string;
  minutesPracticed: number;
  selfRating: number;
  tempoBpm?: number;
  key?: string; // concert key played today
  keys?: string[]; // every concert key practiced today, on a pattern item
  pattern?: string; // library pattern id used today
};

/** The lowest rating you gave among cards, or 0 when none was rated (the rating is optional). */
function lowestRating(cards: SessionItem[]): number {
  const rated = cards.map(c => c.selfRating).filter(r => r > 0);
  return rated.length ? Math.min(...rated) : 0;
}

export const POST = withPlayer(async (req: NextRequest) => {
  const body: { items: SessionItem[]; practicedAt?: string } = await req.json();
  const { items } = body;
  // The browser's local date — the server runs in UTC and would log evening sessions as tomorrow
  const practicedAt = parseDateKey(body.practicedAt) ?? userDay(req).today;

  if (!items?.length) {
    return NextResponse.json({ error: 'No items provided' }, { status: 400 });
  }

  // Fetch current log to get up-to-date cumulative values before writing
  const currentLog = await fetchPracticeLog();
  const currentById = Object.fromEntries(currentLog.map(e => [e.id, e]));

  // The warm-up and starter items have no practice_items row — they're logged
  // to session_log only (via /api/session-log), so skip them here.
  const updates = items.filter(item => !isVirtualId(item.id)).map(item => {
    const current = currentById[item.id];
    if (!current) return Promise.resolve();
    const currentState = { timesPracticed: current.timesPracticed, totalMinutes: current.totalMinutes };
    const update = { minutesPracticed: item.minutesPracticed, selfRating: item.selfRating, practicedAt };
    return updatePracticeEntry(item.id, currentState, { ...update, tempoBpm: item.tempoBpm });
  });

  // Cards of an item you broke down in the chat ("routine:assignment:<item id>:<key>") count
  // toward that item: once a session, with all its cards' minutes and the lowest rating
  const cardsByItem = new Map<string, SessionItem[]>();
  for (const item of items) {
    const c = parseCardId(item.id);
    if (c && currentById[c.id]) cardsByItem.set(c.id, [...(cardsByItem.get(c.id) ?? []), item]);
  }
  for (const [id, cards] of cardsByItem) {
    const current = currentById[id];
    updates.push(
      updatePracticeEntry(
        id,
        { timesPracticed: current.timesPracticed, totalMinutes: current.totalMinutes },
        { minutesPracticed: cards.reduce((t, c) => t + c.minutesPracticed, 0), selfRating: lowestRating(cards), practicedAt }
      )
    );
  }

  await Promise.all(updates);

  // Pattern ladders: an item moves up a rung in the Practice Log once its current pattern is learned, so
  // the next brief uses the harder pattern. With the pattern coach's table: learned = all 12
  // keys at target tempo, and a 1–2 rating puts today's keys back to "not yet" (next session
  // repeats them). Without the table: the older rule, the last 3 sessions rated 4+ (history =
  // earlier sessions from session_log plus today's, since /api/session-log writes in parallel).
  const advancedPatterns: { topic: string; from: string; to: string }[] = [];
  try {
    const { rows } = await fetchSessionLog(365);
    const today = practicedAt;
    const keys = await fetchPatternProgress().catch(() => ({ configured: false, rows: [] }));
    const { goals } = await fetchGoals().catch(() => ({ goals: [] }));
    const since = new Date(Date.now() - 20 * 3600_000).toISOString(); // "today", whatever the server's day
    const below = (pattern: string) => patternTarget(pattern).bpm - TEMPO_STEP;

    // The ramp, per active skill goal: today's new-key cards (the goal item's own card and its
    // "routine:key:<item id>:<key>" cards) all clean at target and rated 3+ → a step toward more
    // keys; any miss → one key fewer next time.
    if (keys.configured) {
      for (const g of goals.filter(g => g.kind === 'skill' && g.status === 'active')) {
        const goalItem = goalItems(g, currentLog)[0];
        if (!goalItem) continue;
        const cards = items.filter(i => i.key && (i.id === goalItem.id || i.id.startsWith(routineId(`key:${goalItem.id}:`))));
        if (!cards.length) continue;
        const pattern = cards[0].pattern ?? currentPattern(goalItem) ?? '';
        const clean = (k: string) => {
          const row = keys.rows.find(r => r.itemId === goalItem.id && r.pattern === pattern && r.writtenKey === storedKey(k));
          return !!row && row.bestBpm >= patternTarget(pattern).bpm && row.updatedAt >= since;
        };
        // The rating is optional: an unrated card counts on the mic's clean runs alone
        const success = cards.every(c => (c.selfRating === 0 || c.selfRating >= 3) && clean(c.key!));
        await setGoalRamp(g.id, nextRamp({ newKeys: g.newKeys, streak: g.rampStreak }, success));
      }
      // A one-key card rated 1–2: that key goes back to "not yet"
      for (const card of items.filter(i => i.id.startsWith(routineId('key:')) && i.key && i.pattern && i.selfRating > 0 && i.selfRating <= 2)) {
        const itemId = card.id.slice(routineId('key:').length).split(':')[0];
        await resetKeysFrom(itemId, card.pattern!, since, below(card.pattern!), storedKey(cycleKey(card.key!)));
      }
    }

    for (const item of items) {
      const entry = currentById[item.id];
      if (!entry || isVirtualId(item.id) || !item.pattern) continue;
      // A goal that finishes at this pattern keeps the item here (e.g. major scales, straight)
      const finish = itemGoal(goals, currentLog, item.id)?.finishPattern;
      const finishesHere = !!finish && finish === currentPattern(entry);
      let next: string | null;
      if (keys.configured) {
        const mine = keys.rows.filter(r => r.itemId === item.id && r.pattern === item.pattern);
        if (item.selfRating > 0 && item.selfRating <= 2) {
          // Keys played today count again next time: just the keys practiced on this card when the
          // session gave the item one card per key or it serves a goal, else every key played today
          const oneKey = items.some(i => i.id.startsWith(routineId(`key:${item.id}:`))) || !!itemGoal(goals, currentLog, item.id);
          const played = item.keys?.length ? item.keys : item.key ? [item.key] : [];
          if (oneKey && played.length) {
            for (const k of played) await resetKeysFrom(item.id, item.pattern, since, below(item.pattern), storedKey(cycleKey(k)));
          } else await resetKeysFrom(item.id, item.pattern, since, below(item.pattern));
          continue;
        }
        next = finishesHere ? null : nextPatternByKeys(entry, mine.filter(r => r.reachedTarget).length, KEYS_TOTAL);
      } else if (finishesHere) {
        next = null;
      } else {
        const history = [
          { pattern: item.pattern, self_rating: item.selfRating },
          ...rows
            .filter(r => r.notion_id === item.id && r.practiced_at !== today)
            .map(r => ({ pattern: r.pattern, self_rating: r.self_rating })),
        ];
        next = nextPattern(entry, history);
      }
      if (!next) continue;
      await updatePracticePattern(item.id, next);
      const from = currentPattern(entry) ?? '';
      advancedPatterns.push({
        topic: entry.topic,
        from: getPattern(from)?.name ?? from,
        to: getPattern(next)?.name ?? next,
      });
    }
  } catch (err) {
    // The session itself is already saved; a failed advance just means it's checked again next time.
    console.error('Pattern advance failed:', err);
  }

  return NextResponse.json({ success: true, updated: items.length, advancedPatterns });
});
