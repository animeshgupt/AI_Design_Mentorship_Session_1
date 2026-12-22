// Who is signed in. People sign in with Google through Supabase Auth, which keeps the session in a
// cookie only the server can read. Used by the middleware, the /auth routes and src/lib/supabase.ts.

import { combineChunks, createServerClient, stringFromBase64URL, type CookieOptions } from '@supabase/ssr';

export const SESSION_COOKIE = 'blue-bridge-session';
/** Where to go after signing in, kept while Google has you. */
export const NEXT_COOKIE = 'blue-bridge-next';

type Cookie = { name: string; value: string };
export type CookieJar = {
  getAll: () => Cookie[];
  setAll: (cookies: (Cookie & { options: CookieOptions })[], headers: Record<string, string>) => void;
};

/** A Supabase client for signing in, signing out and checking the session. Not for practice data. */
export function authClient(jar: CookieJar, url = process.env.NEXT_PUBLIC_SUPABASE_URL!, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!) {
  return createServerClient(url, key, {
    cookies: jar,
    cookieOptions: { name: SESSION_COOKIE, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' },
  });
}

/**
 * The access token in the session cookie, or null. It is not checked here: the middleware has
 * already verified and refreshed it, and Supabase checks it again on every query. Reading it
 * directly (instead of asking the auth client) means a route can never use up the refresh token.
 */
export async function accessTokenFrom(get: (name: string) => string | undefined): Promise<string | null> {
  const raw = await combineChunks(SESSION_COOKIE, get);
  if (!raw) return null;
  try {
    const json = raw.startsWith('base64-') ? stringFromBase64URL(raw.slice('base64-'.length)) : raw;
    const token = JSON.parse(json).access_token;
    return typeof token === 'string' && token ? token : null;
  } catch {
    return null;
  }
}

/** Only a page on this site: a link like ?next=https://other.site must not send you elsewhere. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\') || /[\t\r\n]/.test(next)) return '/';
  return next;
}

/** Compares two strings in time that doesn't depend on where they first differ. */
export function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
