import { supabase } from './supabase';
import { fetchSessionLog } from './sessionLog';
import { fetchPracticeItemStates } from './practiceItems';

// A goal is just a set of existing inventory topics with an optional finish
// date — no name. Anywhere a goal needs to be displayed, derive a label from
// its topics rather than storing one.
export type Goal = {
  id: string;
  topicIds: string[];
  targetDate: string | null;
  createdAt: string;
};

export type GoalProgress = Goal & {
  sessionsInWindow: number;
  windowDays: number;
  avgRating: number | null;
};

const FREQUENCY_WINDOW_DAYS = 14;

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist/i.test(error.message ?? '') ||
    /could not find the table/i.test(error.message ?? '')
  );
}

function toGoal(row: any): Goal {
  return {
    id: row.id,
    topicIds: row.topic_ids ?? [],
    targetDate: row.target_date,
    createdAt: row.created_at,
  };
}

export async function fetchGoals(): Promise<{ configured: boolean; goals: Goal[] }> {
  const { data, error } = await supabase.from('goals').select('*').order('created_at', { ascending: true });
  if (error) {
    if (isMissingTableError(error)) return { configured: false, goals: [] };
    throw error;
  }
  return { configured: true, goals: (data ?? []).map(toGoal) };
}

export async function createGoal(topicIds: string[], targetDate?: string | null): Promise<Goal> {
  // The live table still has a `not null` title column from before goals dropped names —
  // rather than depend on a schema migration being run, satisfy it with an empty placeholder
  // the app never reads or asks for. Safe to drop the column later; nothing here depends on it.
  const { data, error } = await supabase
    .from('goals')
    .insert({ title: '', topic_ids: topicIds, target_date: targetDate ?? null })
    .select()
    .single();
  if (error) throw error;
  return toGoal(data);
}

export async function updateGoal(
  id: string,
  patch: { topicIds?: string[]; targetDate?: string | null }
): Promise<void> {
  const update: Record<string, unknown> = {};
  if (patch.topicIds !== undefined) update.topic_ids = patch.topicIds;
  if (patch.targetDate !== undefined) update.target_date = patch.targetDate;
  const { error } = await supabase.from('goals').update(update).eq('id', id);
  if (error) throw error;
}

export async function deleteGoal(id: string): Promise<void> {
  const { error } = await supabase.from('goals').delete().eq('id', id);
  if (error) throw error;
}

// Progress is always derived, never stored: frequency counts session_log rows
// touching any of the goal's topics within a rolling window; rating averages
// each topic's current state rating. Topics with no practice_items row yet
// (never practiced) are excluded from the rating average rather than treated as 0.
export async function computeGoalProgress(goals: Goal[]): Promise<GoalProgress[]> {
  const [{ rows: sessionRows }, states] = await Promise.all([
    fetchSessionLog(FREQUENCY_WINDOW_DAYS),
    fetchPracticeItemStates(),
  ]);

  return goals.map(goal => {
    const topicSet = new Set(goal.topicIds);
    const sessionsInWindow = sessionRows.filter(r => topicSet.has(r.notion_id)).length;
    const ratings = goal.topicIds
      .map(id => states[id]?.lastRating)
      .filter((r): r is number => typeof r === 'number');
    const avgRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;

    return { ...goal, sessionsInWindow, windowDays: FREQUENCY_WINDOW_DAYS, avgRating };
  });
}
