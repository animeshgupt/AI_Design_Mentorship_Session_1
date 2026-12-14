import { NextRequest, NextResponse } from 'next/server';
import { fetchPracticeLog, updatePracticeEntry, updatePracticePattern } from '@/lib/notion';
import { fetchSessionLog } from '@/lib/sessionLog';
import { currentPattern, nextPattern } from '@/lib/progression';
import { getPattern } from '@/lib/library';
import { upsertPracticeItem } from '@/lib/practiceItems';
import { parseDateKey } from '@/lib/dates';
import { isVirtualId } from '@/lib/routine';

export type SessionItem = {
  id: string;
  minutesPracticed: number;
  selfRating: number;
  tempoBpm?: number;
  key?: string; // concert key played today
  pattern?: string; // library pattern id used today
};

export async function POST(req: NextRequest) {
  const body: { items: SessionItem[]; practicedAt?: string } = await req.json();
  const { items } = body;
  // The browser's local date — the server runs in UTC and would log evening sessions as tomorrow
  const practicedAt = parseDateKey(body.practicedAt);

  if (!items?.length) {
    return NextResponse.json({ error: 'No items provided' }, { status: 400 });
  }

  // Fetch current log to get up-to-date cumulative values before writing
  const currentLog = await fetchPracticeLog();
  const currentById = Object.fromEntries(currentLog.map(e => [e.id, e]));

  // The warm-up and starter items have no Notion page or practice_items row — they're logged
  // to session_log only (via /api/session-log), so skip them here.
  const updates = items.filter(item => !isVirtualId(item.id)).map(item => {
    const current = currentById[item.id];
    if (!current) return Promise.resolve();
    const currentState = { timesPracticed: current.timesPracticed, totalMinutes: current.totalMinutes };
    const update = { minutesPracticed: item.minutesPracticed, selfRating: item.selfRating, practicedAt };
    return Promise.all([
      updatePracticeEntry(item.id, currentState, { ...update, tempoBpm: item.tempoBpm }),
      upsertPracticeItem(item.id, current.topic, currentState, update),
    ]);
  });

  await Promise.all(updates);

  // Pattern ladders: an item whose current pattern is now solid moves up a rung in Notion,
  // so the next brief uses the harder pattern. History = earlier sessions from session_log
  // plus today's (built here, since /api/session-log writes today's rows in parallel).
  const advancedPatterns: { topic: string; from: string; to: string }[] = [];
  try {
    const { rows } = await fetchSessionLog(365);
    const today = practicedAt ?? new Date().toISOString().split('T')[0];
    for (const item of items) {
      const entry = currentById[item.id];
      if (!entry || isVirtualId(item.id) || !item.pattern) continue;
      const history = [
        { pattern: item.pattern, self_rating: item.selfRating },
        ...rows
          .filter(r => r.notion_id === item.id && r.practiced_at !== today)
          .map(r => ({ pattern: r.pattern, self_rating: r.self_rating })),
      ];
      const next = nextPattern(entry, history);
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
}
