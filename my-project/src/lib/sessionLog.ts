import { supabase } from './supabase';

export type SessionLogRow = {
  notion_id: string;
  topic: string;
  minutes_practiced: number;
  self_rating: number;
  practiced_at: string; // YYYY-MM-DD
  created_at: string;
};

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
  rows: { notionId: string; topic: string; minutesPracticed: number; selfRating: number }[],
  practicedAt?: string // the user's local date, sent by the browser — the server (UTC) can't know it
): Promise<{ configured: boolean }> {
  const practiced_at = practicedAt ?? new Date().toISOString().split('T')[0];

  const { error } = await supabase.from('session_log').insert(
    rows.map(r => ({
      notion_id: r.notionId,
      topic: r.topic,
      minutes_practiced: r.minutesPracticed,
      self_rating: r.selfRating,
      practiced_at,
    }))
  );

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
