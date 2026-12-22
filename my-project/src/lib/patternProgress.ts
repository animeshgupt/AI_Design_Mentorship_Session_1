// Server-only: the pattern coach's progress per item, pattern and key (Supabase table
// pattern_progress, see supabase/migrations/20261214_pattern_progress.sql). Until that migration
// is run, reads return configured:false and the client keeps progress in localStorage.

import { supabase } from './supabase';
import { ASSIGNMENT_PATTERN } from './assignments';
import type { PatternKeyRow } from './patternCoach';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message ?? '')
  );
}

type Row = { item_id: string; pattern: string; written_key: string; best_bpm: number; reached_target: boolean; updated_at: string };
const toRow = (r: Row): PatternKeyRow => ({
  itemId: r.item_id,
  pattern: r.pattern,
  writtenKey: r.written_key,
  bestBpm: r.best_bpm,
  reachedTarget: r.reached_target,
  updatedAt: r.updated_at,
});

/** Progress rows: everything for one item, or every item's patterns (teacher's work left out: its
 *  keys aren't a pattern ladder, so goals, plans and the quiz don't count them). */
export async function fetchPatternProgress(itemId?: string): Promise<{ configured: boolean; rows: PatternKeyRow[] }> {
  let query = supabase.from('pattern_progress').select('*');
  if (itemId) query = query.eq('item_id', itemId);
  const { data, error } = await query;
  if (isMissingTable(error)) return { configured: false, rows: [] };
  if (error) throw new Error(error.message);
  const rows = (data as Row[]).map(toRow);
  return { configured: true, rows: itemId ? rows : rows.filter(r => r.pattern !== ASSIGNMENT_PATTERN) };
}

/** Save a key's best tempo; reaching the target is sticky unless `reset` (a 1–2 rating). */
export async function savePatternKey(row: {
  itemId: string;
  pattern: string;
  writtenKey: string;
  bestBpm: number;
  reachedTarget: boolean;
}): Promise<{ configured: boolean }> {
  const { error } = await supabase.from('pattern_progress').upsert({
    item_id: row.itemId,
    pattern: row.pattern,
    written_key: row.writtenKey,
    best_bpm: Math.round(row.bestBpm),
    reached_target: row.reachedTarget,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'owner,item_id,pattern,written_key' });
  if (isMissingTable(error)) return { configured: false };
  if (error) throw new Error(error.message);
  return { configured: true };
}

/**
 * A 1–2 rating: keys played since `sinceIso` go back to "not yet" (best tempo just under the
 * target, so they aren't "almost" either) and the next session repeats them. `writtenKey`: just
 * that key (a session card for one key).
 */
export async function resetKeysFrom(
  itemId: string,
  pattern: string,
  sinceIso: string,
  belowBpm: number,
  writtenKey?: string
): Promise<void> {
  let query = supabase
    .from('pattern_progress')
    .update({ reached_target: false, best_bpm: belowBpm })
    .eq('item_id', itemId)
    .eq('pattern', pattern)
    .gte('updated_at', sinceIso)
    .gte('best_bpm', belowBpm);
  if (writtenKey) query = query.eq('written_key', writtenKey);
  const { error } = await query;
  if (error && !isMissingTable(error)) throw new Error(error.message);
}
