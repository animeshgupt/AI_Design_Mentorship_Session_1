import { supabase } from './supabase';

export type SessionLogRow = {
  notion_id: string;
  topic: string;
  minutes_practiced: number;
  self_rating: number;
  practiced_at: string; // YYYY-MM-DD
  created_at: string;
  key?: string | null; // concert key played (technique items) — needs the 20261213 migration
  pattern?: string | null; // library pattern id used — needs the 20261213 migration
};

// Postgres "undefined column" / PostgREST "column not in schema cache": the 20261213
// key/pattern migration hasn't been run yet.
function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /column .* (does not exist|of 'session_log')/i.test(error.message ?? '');
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist/i.test(error.message ?? '') ||
    /could not find the table/i.test(error.message ?? '')
  );
}

export async function insertSessionLog(
  rows: {
    notionId: string;
    topic: string;
    minutesPracticed: number;
    selfRating: number;
    key?: string | null;
    pattern?: string | null;
  }[],
  practicedAt?: string // the user's local date, sent by the browser — the server (UTC) can't know it
): Promise<{ configured: boolean }> {
  const practiced_at = practicedAt ?? new Date().toISOString().split('T')[0];

  const base = rows.map(r => ({
    notion_id: r.notionId,
    topic: r.topic,
    minutes_practiced: r.minutesPracticed,
    self_rating: r.selfRating,
    practiced_at,
  }));
  let { error } = await supabase
    .from('session_log')
    .insert(base.map((row, i) => ({ ...row, key: rows[i].key ?? null, pattern: rows[i].pattern ?? null })));

  // Until the key/pattern migration is run, keep recording the session itself rather than
  // lose it — the client treats this call as best-effort and wouldn't show the failure.
  if (isMissingColumnError(error)) {
    console.warn('session_log has no key/pattern columns yet — run supabase/migrations/20261213_session_log_key_pattern.sql');
    ({ error } = await supabase.from('session_log').insert(base));
  }

  if (error) {
    if (isMissingTableError(error)) return { configured: false };
    throw error;
  }
  return { configured: true };
}

export async function fetchSessionLog(
  days: number
): Promise<{ configured: boolean; rows: SessionLogRow[] }> {
  const since = new Date();
  since.setDate(since.getDate() - days);
  const sinceStr = since.toISOString().split('T')[0];

  const { data, error } = await supabase
    .from('session_log')
    .select('*')
    .gte('practiced_at', sinceStr)
    .order('practiced_at', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) return { configured: false, rows: [] };
    throw error;
  }
  return { configured: true, rows: data as SessionLogRow[] };
}
