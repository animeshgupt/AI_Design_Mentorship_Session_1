// Teacher's work in Supabase (assignments). Server-only. Without the table, the list is empty
// and saving says which migration to run.

import { supabase } from './supabase';
import type { Assignment, AssignmentDraft } from './assignments';

export const ASSIGNMENTS_MIGRATION = 'Run supabase/migrations/20261220_assignments.sql in Supabase first.';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find the table/i.test(error.message ?? ''));
}

type Row = {
  id: string;
  created_at: string;
  raw: string;
  title: string;
  understood: string;
  formula: string | null;
  shape: string | null;
  keys: string[] | null;
  split: string;
  minutes_per_key: number;
  how_to: string[] | null;
  due: string;
  question: string | null;
  status: string;
};

const toAssignment = (r: Row): Assignment => ({
  id: r.id,
  createdAt: r.created_at,
  raw: r.raw,
  title: r.title,
  understood: r.understood,
  formula: r.formula,
  shape: r.shape === 'asWritten' ? 'asWritten' : 'upDown',
  keys: r.keys ?? [],
  split: r.split === 'all' ? 'all' : 'spread',
  minutesPerKey: r.minutes_per_key,
  howTo: r.how_to ?? [],
  due: String(r.due).slice(0, 10),
  question: r.question,
  status: r.status === 'done' ? 'done' : 'active',
});

/** Active first, then newest. */
export async function fetchAssignments(): Promise<{ configured: boolean; assignments: Assignment[] }> {
  const { data, error } = await supabase.from('assignments').select('*').order('created_at', { ascending: false }).limit(50);
  if (error) {
    if (isMissingTable(error)) return { configured: false, assignments: [] };
    throw error;
  }
  const all = ((data ?? []) as Row[]).map(toAssignment);
  return { configured: true, assignments: [...all.filter(a => a.status === 'active'), ...all.filter(a => a.status !== 'active')] };
}

export async function insertAssignment(d: AssignmentDraft): Promise<Assignment> {
  const { data, error } = await supabase
    .from('assignments')
    .insert({
      raw: d.raw,
      title: d.title,
      understood: d.understood,
      formula: d.formula,
      shape: d.shape,
      keys: d.keys,
      split: d.split,
      minutes_per_key: d.minutesPerKey,
      how_to: d.howTo,
      due: d.due,
      question: d.question,
    })
    .select('*')
    .single();
  if (error) throw isMissingTable(error) ? new Error(ASSIGNMENTS_MIGRATION) : error;
  return toAssignment(data as Row);
}

export async function setAssignmentStatus(id: string, status: 'active' | 'done'): Promise<void> {
  const { error } = await supabase.from('assignments').update({ status }).eq('id', id);
  if (error) throw isMissingTable(error) ? new Error(ASSIGNMENTS_MIGRATION) : error;
}

export async function deleteAssignment(id: string): Promise<void> {
  const { error } = await supabase.from('assignments').delete().eq('id', id);
  if (error) throw isMissingTable(error) ? new Error(ASSIGNMENTS_MIGRATION) : error;
}
