// Client-side: what this browser remembers for the signed-in person (today's plan, a session in
// progress, listens). Each key carries the person's id, so two people sharing an iPad never see
// each other's. Device settings (theme, mic, stand view) stay in plain localStorage.

let prefix = '';

// Keys from before there were accounts. Only the app's owner ever had any.
const OLD_KEYS = [
  'jazz-coach:brief:', 'jazz-coach:session:', 'jazz-coach:coach-skip:', 'tune-listens:', 'tune-progress:', 'tune-segments:',
  'tune-ladder:', 'tune-approx:', 'pattern-progress:', 'practice-days-per-week', 'jazz-coach:not-needed',
];

/** Call once the person is known, before anything reads. The owner's older data moves over. */
export function rememberPerson(person: { id: string; isOwner: boolean }) {
  prefix = `person:${person.id}:`;
  if (!person.isOwner) return;
  try {
    for (const k of Object.keys(localStorage).filter(k => OLD_KEYS.some(o => k.startsWith(o)))) {
      if (localStorage.getItem(prefix + k) === null) localStorage.setItem(prefix + k, localStorage.getItem(k)!);
      localStorage.removeItem(k);
    }
  } catch {
    // Storage unavailable or full: the older data stays where it was
  }
}

export const personStorage = {
  getItem: (key: string) => localStorage.getItem(prefix + key),
  setItem: (key: string, value: string) => localStorage.setItem(prefix + key, value),
  removeItem: (key: string) => localStorage.removeItem(prefix + key),
  /** This person's keys, without the id. */
  keys: () => Object.keys(localStorage).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length)),
};

/** Forget today's plan and any session in progress: they name keys for the saxophone you had before. */
export function clearTodaysPlan() {
  for (const k of personStorage.keys()) if (/^jazz-coach:(brief|session):/.test(k)) personStorage.removeItem(k);
}
