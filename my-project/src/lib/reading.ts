// Reading speed: single notes on the staff, one after another, against the clock. You play each
// one on the horn (the mic hears it) or tap its name. Written pitch for Eb alto; pitch class only,
// so any octave you play counts. Client-safe (no Supabase here).

import { noteAt, notePosition, type NotationNote } from './notation';
import { hash } from './quiz';

export const READING_SIZE = 20;
const NATURAL_PC = [0, 2, 4, 5, 7, 9, 11];
const LETTERS = 'CDEFGAB';

/** Written note name, e.g. "F#", "Bb". */
export function readingName(n: NotationNote): string {
  const [pitch] = n.key.split('/');
  return pitch[0].toUpperCase() + pitch.slice(1);
}
/** Written pitch class (C = 0). */
export const readingPc = (n: NotationNote) => ((notePosition(n).absolute % 12) + 12) % 12;

/**
 * `n` notes from written C4 up to C6 (the alto's middle two octaves), about a third with a sharp
 * or flat, never the same note twice in a row, never E#, B#, Fb or Cb. The same seed gives the
 * same notes.
 */
export function readingNotes(seed: string, n = READING_SIZE): NotationNote[] {
  let x = hash(seed) || 1;
  const rand = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 2 ** 32;
  };
  // Staff positions: C4 … B5, then C6
  const spots: { li: number; oct: number }[] = [];
  for (const oct of [4, 5]) for (let li = 0; li < 7; li++) spots.push({ li, oct });
  spots.push({ li: 0, oct: 6 });
  const out: NotationNote[] = [];
  while (out.length < n) {
    const { li, oct } = spots[Math.floor(rand() * spots.length)];
    let acc = 0;
    if (rand() < 0.35) acc = rand() < 0.5 ? 1 : -1;
    const name = LETTERS[li] + (acc > 0 ? '#' : acc < 0 ? 'b' : '');
    if (['E#', 'B#', 'Fb', 'Cb'].includes(name)) acc = 0;
    const note = noteAt(li, oct * 12 + NATURAL_PC[li] + acc);
    if (out.length && out[out.length - 1].key === note.key) continue;
    out.push(note);
  }
  return out;
}

export type ReadingRun = { day: string; notes: number; correct: number; median_ms: number | null; mode: 'mic' | 'tap'; created_at?: string };

/** The middle time (ms) of the right answers, or null with none. */
export function medianMs(times: number[]): number | null {
  if (!times.length) return null;
  const s = [...times].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/**
 * Last run and best run. Best is the fastest median among runs with at least 80% right, so
 * rushing and guessing doesn't set a record. `runs` newest first.
 */
export function readingRecord(runs: ReadingRun[]): { last: ReadingRun | null; best: ReadingRun | null } {
  const fair = runs.filter(r => r.median_ms != null && r.notes > 0 && r.correct / r.notes >= 0.8);
  const best = fair.reduce<ReadingRun | null>((b, r) => (!b || r.median_ms! < b.median_ms! ? r : b), null);
  return { last: runs[0] ?? null, best };
}

/** "1.8 s" */
export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
