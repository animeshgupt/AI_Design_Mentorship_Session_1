// Buttons under a question the coach asks. The app adds "My own answer" after them.

/** Whether an answer ends by asking something, so it should come with buttons. */
export function endsWithQuestion(text: string): boolean {
  const last = text.trim().split(/\n+/).at(-1) ?? '';
  return /\?["”')*\s]*$/.test(last) || /\?[^?]{0,120}$/.test(last);
}

/** Answers worth showing as buttons: short, different, at most four, without an "other" of its own. */
export function cleanOptions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const o of raw) {
    if (typeof o !== 'string') continue;
    const s = o.trim().replace(/\.$/, '');
    if (!s || s.length > 80 || /^(other|something else|(type )?my own answer|none of (these|the above))\b/i.test(s)) continue;
    if (!out.some(x => x.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out.length >= 2 ? out.slice(0, 4) : [];
}
