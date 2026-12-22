// Server-only: never import this in client components or pages' client code.
//
// Every query runs as the signed-in person, so the database's own rules (row level security, see
// supabase/migrations/20261224_people.sql) decide what they can see: only their own rows. The app
// never has to remember an owner filter.
//
// The one exception is scheduled work, where nobody is signed in: asPerson() uses the service role
// key, which skips those rules, so every request it sends is limited to one person here.

import { AsyncLocalStorage } from 'node:async_hooks';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { accessTokenFrom } from './session';

const scheduledFor = new AsyncLocalStorage<string>();

/** Run `work` for one person with nobody signed in (the weekly review). */
export function asPerson<T>(personId: string, work: () => Promise<T>): Promise<T> {
  return scheduledFor.run(personId, work);
}

/** Limits a service role request to one person's rows. Anything it can't limit is refused. */
export function limitToPerson(url: URL, init: RequestInit, personId: string): { url: URL; init: RequestInit } {
  if (!url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/rest/v1/rpc/')) {
    throw new Error('Scheduled work can only read and write tables');
  }
  const limited = new URL(url);
  const method = (init.method ?? 'GET').toUpperCase();
  if (method !== 'POST') {
    limited.searchParams.append('owner', `eq.${personId}`);
    return { url: limited, init };
  }
  if (/resolution=/.test(new Headers(init.headers).get('prefer') ?? '')) {
    throw new Error('Scheduled work can add rows but not replace them');
  }
  const body = JSON.parse(String(init.body));
  const own = (row: object) => ({ ...row, owner: personId });
  const columns = limited.searchParams.get('columns');
  if (columns) limited.searchParams.set('columns', `${columns},"owner"`);
  return { url: limited, init: { ...init, body: JSON.stringify(Array.isArray(body) ? body.map(own) : own(body)) } };
}

async function fetchAsPerson(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const personId = scheduledFor.getStore();
  if (personId) {
    const limited = limitToPerson(new URL(String(input)), { ...init, headers }, personId);
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    headers.set('apikey', key);
    headers.set('Authorization', `Bearer ${key}`);
    return fetch(limited.url, { ...limited.init, headers });
  }
  const jar = await cookies();
  const token = await accessTokenFrom(name => jar.get(name)?.value);
  if (!token) throw new Error('Not signed in');
  headers.set('Authorization', `Bearer ${token}`);
  return fetch(input, { ...init, headers });
}

export const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: fetchAsPerson },
});

/** Everyone with an account, for scheduled work only. */
export async function everyone(): Promise<string[]> {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.from('people').select('id');
  if (error) throw new Error(error.message);
  return (data ?? []).map(p => p.id as string);
}
