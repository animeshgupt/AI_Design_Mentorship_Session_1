// "YYYY-MM-DD" for the given moment in the *local* timezone.
// Don't use toISOString() for practice dates — that's UTC, which rolls over to tomorrow
// in the evening (after 6 PM Central), so sessions got logged a day late.
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// Accepts a client-sent date only if it's a real YYYY-MM-DD; otherwise undefined.
export function parseDateKey(value: unknown): string | undefined {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}
