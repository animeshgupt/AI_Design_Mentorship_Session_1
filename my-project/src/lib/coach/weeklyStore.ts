// The weekly review, kept so the Coach panel can show it: the daily job writes one before each person's lesson
// (src/app/api/cron/weekly-review), and a review run through /api/coach/weekly is kept too.
// Without the table the review still runs; it just isn't kept.

import type { UserDay } from '@/lib/dates';
import { supabase } from '@/lib/supabase';
import { decisionViews } from './apply';
import { proposalOf, weekly, loadCoachContext } from './decisions';

export type WeeklyItem = { id: string; kind: string; goalId: string; part: string | null; label: string; reason: string; proposal: Record<string, unknown> };
export type WeeklyReview = { id: string; createdAt: string; source: 'auto' | 'asked'; summary: string; proposals: WeeklyItem[] };

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? ''));

/** Run the review now and keep it. Null when the coach couldn't do it. */
export async function runWeeklyReview(source: WeeklyReview['source'], day?: UserDay): Promise<WeeklyReview | null> {
  const ctx = await loadCoachContext([], day);
  const run = await weekly(ctx);
  if (!run) return null;
  const views = decisionViews(run.proposals, ctx);
  const review: WeeklyReview = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source,
    summary: run.summary,
    proposals: run.proposals.map((d, i) => ({ ...views[i], proposal: proposalOf(d) as unknown as Record<string, unknown> })),
  };
  const { error } = await supabase
    .from('weekly_reviews')
    .insert({ id: review.id, created_at: review.createdAt, source, summary: review.summary, proposals: review.proposals });
  if (error && !missing(error)) console.error('Saving the weekly review failed:', error.message);
  return review;
}

/** The newest review from the last `days` days, or null. */
export async function latestWeeklyReview(days = 7): Promise<WeeklyReview | null> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('weekly_reviews')
    .select('*')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  const r = data[0] as { id: string; created_at: string; source: string; summary: string; proposals: WeeklyItem[] };
  return { id: r.id, createdAt: r.created_at, source: r.source === 'asked' ? 'asked' : 'auto', summary: r.summary, proposals: r.proposals ?? [] };
}
