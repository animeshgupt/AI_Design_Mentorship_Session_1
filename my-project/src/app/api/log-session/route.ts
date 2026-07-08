import { NextRequest, NextResponse } from 'next/server';
import { fetchPracticeLog, updatePracticeEntry } from '@/lib/notion';
import { upsertPracticeItem } from '@/lib/practiceItems';

export type SessionItem = {
  id: string;
  minutesPracticed: number;
  selfRating: number;
};

export async function POST(req: NextRequest) {
  const { items }: { items: SessionItem[] } = await req.json();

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
    const update = { minutesPracticed: item.minutesPracticed, selfRating: item.selfRating };
    return Promise.all([
      updatePracticeEntry(item.id, currentState, update),
      upsertPracticeItem(item.id, current.topic, currentState, update),
    ]);
  });

  await Promise.all(updates);

  return NextResponse.json({ success: true, updated: items.length });
}
