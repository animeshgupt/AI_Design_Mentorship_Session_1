// The app's password gate. Runs in middleware (Edge) and in the login route (Node), so it only
// uses Web Crypto, which both have.
//
// The login cookie holds a signed token derived from APP_PASSWORD, never the password itself.
// Changing APP_PASSWORD on Vercel signs everyone out.

export const AUTH_COOKIE = 'app_auth';
const TOKEN_LABEL = 'jazzcoach-session-v1';

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 of a fixed label, keyed with the password: the value stored in the cookie. */
export async function sessionToken(password: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(TOKEN_LABEL)));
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

/** True when the cookie value is the token for the current APP_PASSWORD. */
export async function isValidSession(cookie: string | undefined, password: string | undefined): Promise<boolean> {
  if (!cookie || !password) return false;
  return safeEqual(cookie, await sessionToken(password));
}

// Slows down password guessing. Failed attempts are counted per IP address; after MAX_FAILURES
// within WINDOW_MS that address is locked out until the window ends. The count lives in the
// server's memory, so it is best-effort on Vercel (each server instance counts separately and
// a cold start resets it), but it turns a fast guessing loop into a slow one.
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; first: number }>();

/** Seconds until this address may try again, or 0 if it may try now. */
export function lockedFor(ip: string, now = Date.now()): number {
  const f = failures.get(ip);
  if (!f) return 0;
  if (now - f.first >= WINDOW_MS) {
    failures.delete(ip);
    return 0;
  }
  return f.count >= MAX_FAILURES ? Math.ceil((f.first + WINDOW_MS - now) / 1000) : 0;
}

export function recordFailure(ip: string, now = Date.now()): void {
  const f = failures.get(ip);
  if (!f || now - f.first >= WINDOW_MS) failures.set(ip, { count: 1, first: now });
  else f.count++;
}

export function clearFailures(ip: string): void {
  failures.delete(ip);
}
