// "YYYY-MM-DD" for the given moment: in the browser's own time zone, or in `timeZone` when given.
// Don't use toISOString() for practice dates — that's UTC, which rolls over to tomorrow
// in the evening (after 6 PM Central), so sessions got logged a day late.
// API routes run in UTC on Vercel: use userDay(req) there, not localDateKey() on its own.
export function localDateKey(d: Date = new Date(), timeZone?: string): string {
  if (timeZone) {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
    const part = (type: string) => parts.find(p => p.type === type)!.value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Accepts a client-sent date only if it's a real YYYY-MM-DD; otherwise undefined.
export function parseDateKey(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}

/** A date key `n` days later (or earlier), whatever the time zone. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Whole days from one date key to another. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

// ─── The user's day, on the server ────────────────────────────────────────────

const TIME_ZONE_COOKIE = 'time-zone';

/** Browser: tell the server which time zone "today" is in. A cookie, so every API call carries it. */
export function rememberTimeZone(): void {
  if (typeof document === 'undefined') return;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (zone) document.cookie = `${TIME_ZONE_COOKIE}=${encodeURIComponent(zone)}; path=/; max-age=31536000; samesite=lax`;
}

export type UserDay = { today: string; timeZone?: string };

/**
 * Server: today where the user is, and their time zone for placing saved timestamps on a day.
 * Without a usable cookie (the weekly cron, a first request) it's the server's own day.
 */
export function userDay(req?: { cookies: { get(name: string): { value: string } | undefined } }, now: Date = new Date()): UserDay {
  const timeZone = req?.cookies.get(TIME_ZONE_COOKIE)?.value;
  try {
    if (timeZone) return { today: localDateKey(now, timeZone), timeZone };
  } catch {
    // Not a time zone this server knows
  }
  return { today: localDateKey(now) };
}
