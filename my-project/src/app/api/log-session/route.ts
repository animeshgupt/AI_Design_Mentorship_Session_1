import { NextRequest, NextResponse } from 'next/server';
import { fetchPracticeLog, updatePracticeEntry } from '@/lib/notion';
import { upsertPracticeItem } from '@/lib/practiceItems';
import { parseDateKey } from '@/lib/dates';

export type SessionItem = {
  id: string;
  minutesPracticed: number;
  selfRating: number;
  tempoBpm?: number;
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

  const updates = items.map(item => {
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

  return NextResponse.json({ success: true, updated: items.length });
}
