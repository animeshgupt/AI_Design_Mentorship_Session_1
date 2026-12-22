import { localDateKey } from './dates';
import { supabase } from './supabase';

export type PracticeItemState = {
  notionId: string;
  lastRating: number;
  lastPracticed: string;
  timesPracticed: number;
  totalMinutes: number;
};

export async function fetchPracticeItemStates(): Promise<Record<string, PracticeItemState>> {
  const { data, error } = await supabase.from('practice_items').select('*');
  if (error) throw error;

  return Object.fromEntries(
    (data ?? []).map(row => [
      row.notion_id,
      {
        notionId: row.notion_id,
        lastRating: row.last_rating,
        lastPracticed: row.last_practiced,
        timesPracticed: row.times_practiced,
        totalMinutes: row.total_minutes,
      },
    ])
  );
}

export async function upsertPracticeItem(
  notionId: string,
  topic: string,
  current: { timesPracticed: number; totalMinutes: number },
  update: { minutesPracticed: number; selfRating: number; practicedAt?: string }
): Promise<void> {
  const { error } = await supabase.from('practice_items').upsert({
    notion_id: notionId,
    topic,
    last_rating: update.selfRating,
    last_practiced: update.practicedAt ?? localDateKey(),
    times_practiced: current.timesPracticed + 1,
    total_minutes: current.totalMinutes + update.minutesPracticed,
    updated_at: new Date().toISOString(),
  });

  if (error) throw error;
}
