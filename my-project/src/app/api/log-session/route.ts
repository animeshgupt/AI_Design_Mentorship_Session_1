import { NextRequest, NextResponse } from 'next/server';
import { fetchPracticeLog, updatePracticeEntry } from '@/lib/notion';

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
    return updatePracticeEntry(
      item.id,
      { timesPracticed: current.timesPracticed, totalMinutes: current.totalMinutes },
      { minutesPracticed: item.minutesPracticed, selfRating: item.selfRating }
    );
  });

  await Promise.all(updates);

  return NextResponse.json({ success: true, updated: items.length });
}
