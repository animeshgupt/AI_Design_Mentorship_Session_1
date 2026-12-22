// Server-only: the signed-in person's own row in `people`.

import { supabase } from './supabase';

export type Person = { id: string; name: string; isOwner: boolean };

/** The signed-in person, or null when they have a session but no account here. */
export async function currentPerson(): Promise<Person | null> {
  const { data, error } = await supabase.from('people').select('id, name, is_owner').maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { id: data.id, name: data.name, isOwner: data.is_owner } : null;
}
