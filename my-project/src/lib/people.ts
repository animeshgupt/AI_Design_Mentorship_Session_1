// Server-only: the signed-in person's own row in `people`.

import type { Player } from './player';
import { supabase } from './supabase';

/** `instrument` is null until they've filled in their profile. */
export type Person = Omit<Player, 'instrument'> & { id: string; instrument: Player['instrument'] | null };

export const PERSON_COLUMNS = 'id, name, is_owner, instrument, lesson_day, lesson_time, time_zone';
type Row = { id: string; name: string; is_owner: boolean; instrument: Person['instrument']; lesson_day: number | null; lesson_time: string | null; time_zone: string | null };
export const toPerson = (r: Row): Person => ({
  id: r.id,
  name: r.name,
  isOwner: r.is_owner,
  instrument: r.instrument,
  lessonDay: r.lesson_day,
  lessonTime: r.lesson_time?.slice(0, 5) ?? null, // Postgres says 17:00:00
  timeZone: r.time_zone,
});

/** The signed-in person, or null when they have a session but no account here. */
export async function currentPerson(): Promise<Person | null> {
  const { data, error } = await supabase.from('people').select(PERSON_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? toPerson(data as Row) : null;
}

export type Profile = { name: string; instrument: Player['instrument']; lessonDay: number | null; lessonTime: string | null; timeZone: string };

/** What the profile form sent, checked. Throws with a plain reason. */
export function readProfile(body: Record<string, unknown>): Profile {
  const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 40) throw new Error('Enter your name, up to 40 characters.');
  if (body.instrument !== 'alto' && body.instrument !== 'tenor') throw new Error('Choose alto or tenor.');
  const timeZone = String(body.timeZone ?? '');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    if (!timeZone) throw new Error();
  } catch {
    throw new Error("Couldn't tell your time zone.");
  }
  const day = body.lessonDay;
  if (day === null) return { name, instrument: body.instrument, lessonDay: null, lessonTime: null, timeZone };
  if (typeof day !== 'number' || !Number.isInteger(day) || day < 0 || day > 6) throw new Error('Choose your lesson day.');
  const time = body.lessonTime;
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Enter your lesson time.');
  return { name, instrument: body.instrument, lessonDay: day, lessonTime: time, timeZone };
}

export async function saveProfile(p: Profile): Promise<void> {
  const me = await currentPerson();
  if (!me) throw new Error('No account');
  const { error } = await supabase
    .from('people')
    .update({ name: p.name, instrument: p.instrument, lesson_day: p.lessonDay, lesson_time: p.lessonTime, time_zone: p.timeZone })
    .eq('id', me.id);
  if (error) throw new Error(error.message);
}
