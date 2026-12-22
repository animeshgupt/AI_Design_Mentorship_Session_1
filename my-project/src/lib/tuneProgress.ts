// Server-only: the tune learning ladder's progress (Supabase table tune_progress, see
// supabase/migrations/20261214_tune_progress.sql). Until that migration is run, reads return
// configured:false and the client keeps progress in localStorage instead.

import { supabase } from './supabase';
import { fetchSegments } from './tuneSegments';
import type { ProgressRow } from './tuneLadder';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message ?? '')
  );
}

type Row = { tune_id: string; start_bar: number; end_bar: number; rung: string; completed_at: string };
const toProgress = (r: Row): ProgressRow => ({
  tuneId: r.tune_id,
  startBar: r.start_bar,
  endBar: r.end_bar,
  rung: r.rung,
  completedAt: r.completed_at,
});

/**
 * Ladder progress, for one tune or all. Before the migration: configured:false, with parts
 * learned in the old tune player (tune_segments) counted as Sing + Melody done.
 */
export async function fetchProgress(tuneId?: string): Promise<{ configured: boolean; rows: ProgressRow[] }> {
  let query = supabase.from('tune_progress').select('*');
  if (tuneId) query = query.eq('tune_id', tuneId);
  const { data, error } = await query;
  if (isMissingTable(error)) {
    const { segments } = await fetchSegments(tuneId).catch(() => ({ segments: [] }));
    const rows = segments.flatMap(s =>
      ['sing', 'melody'].map(rung => ({ tuneId: s.tuneId, startBar: s.startBar, endBar: s.endBar, rung, completedAt: s.learnedAt }))
    );
    return { configured: false, rows };
  }
  if (error) throw new Error(error.message);
  return { configured: true, rows: (data as Row[]).map(toProgress) };
}

export async function setRungDone(
  row: { tuneId: string; startBar: number; endBar: number; rung: string },
  done: boolean
): Promise<{ configured: boolean }> {
  const match = { tune_id: row.tuneId, start_bar: row.startBar, end_bar: row.endBar, rung: row.rung };
  const { error } = done
    ? await supabase.from('tune_progress').upsert({ ...match, completed_at: new Date().toISOString() }, { onConflict: 'owner,tune_id,start_bar,end_bar,rung' })
    : await supabase.from('tune_progress').delete().match(match);
  if (isMissingTable(error)) return { configured: false };
  if (error) throw new Error(error.message);
  return { configured: true };
}
