// Reading-speed runs in Supabase (reading_runs). Without the table the drill still runs; it just
// can't show your last and best times.

import { supabase } from './supabase';
import type { ReadingRun } from './reading';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find the table/i.test(error.message ?? ''));
}

/** Newest first. */
export async function fetchReadingRuns(limit = 30): Promise<{ configured: boolean; runs: ReadingRun[] }> {
  const { data, error } = await supabase.from('reading_runs').select('day, notes, correct, median_ms, mode, created_at').order('created_at', { ascending: false }).limit(limit);
  if (error) {
    if (isMissingTable(error)) return { configured: false, runs: [] };
    throw error;
  }
  return { configured: true, runs: (data ?? []) as ReadingRun[] };
}

export async function saveReadingRun(run: ReadingRun): Promise<boolean> {
  const { error } = await supabase.from('reading_runs').insert(run);
  if (error) {
    if (isMissingTable(error)) return false;
    throw error;
  }
  return true;
}
