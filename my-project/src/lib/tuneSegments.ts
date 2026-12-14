// Server-only: parts of a tune you've marked learned (Supabase table tune_segments, see
// supabase/migrations/20261214_tune_segments.sql). Until that migration is run, reads return
// configured:false and the client keeps progress in localStorage instead.

import { supabase } from './supabase';

export type TuneSegment = { tuneId: string; startBar: number; endBar: number; label?: string | null; learnedAt: string };

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message ?? '')
  );
}

type Row = { tune_id: string; start_bar: number; end_bar: number; label: string | null; learned_at: string };
const toSegment = (r: Row): TuneSegment => ({
  tuneId: r.tune_id,
  startBar: r.start_bar,
  endBar: r.end_bar,
  label: r.label,
  learnedAt: r.learned_at,
});

/** Learned parts, for one tune or all. configured:false when the table doesn't exist yet. */
export async function fetchSegments(tuneId?: string): Promise<{ configured: boolean; segments: TuneSegment[] }> {
  let query = supabase.from('tune_segments').select('*');
  if (tuneId) query = query.eq('tune_id', tuneId);
  const { data, error } = await query;
  if (isMissingTable(error)) return { configured: false, segments: [] };
  if (error) throw new Error(error.message);
  return { configured: true, segments: (data as Row[]).map(toSegment) };
}

export async function setSegmentLearned(
  seg: { tuneId: string; startBar: number; endBar: number; label?: string },
  learned: boolean
): Promise<{ configured: boolean }> {
  const match = { tune_id: seg.tuneId, start_bar: seg.startBar, end_bar: seg.endBar };
  const { error } = learned
    ? await supabase.from('tune_segments').upsert({ ...match, label: seg.label ?? null, learned_at: new Date().toISOString() })
    : await supabase.from('tune_segments').delete().match(match);
  if (isMissingTable(error)) return { configured: false };
  if (error) throw new Error(error.message);
  return { configured: true };
}
