// Learning stages for a tune, in order: get the melody in your ears and fingers, then play
// with a backing track, then improvise over the changes. Client-safe.

export const TUNE_STAGES = ['Melody', 'Backing', 'Improv'] as const;
export type TuneStage = (typeof TUNE_STAGES)[number];

/** The stage stored on a tune item (its Pattern field), Melody if none. */
export function stageOf(pattern: string | undefined | null): TuneStage {
  return (TUNE_STAGES as readonly string[]).includes(pattern ?? '') ? (pattern as TuneStage) : 'Melody';
}

// The tune's form split into parts: 8-bar phrases lettered by their chords (A A B A),
// or one part for short forms like a 12-bar blues.
export type FormPart = { label: string; startBar: number; endBar: number }; // 1-based, inclusive

export function formParts(chordChanges: string[]): FormPart[] {
  const n = chordChanges.length;
  if (!n) return [];
  if (n < 16 || (n % 8 !== 0 && n < 24)) {
    // 12-bar blues and odd forms: thirds of a blues, else 4-bar phrases
    const size = n === 12 ? 4 : n % 4 === 0 ? 4 : n;
    return Array.from({ length: Math.ceil(n / size) }, (_, i) => ({
      label: `${i * size + 1}–${Math.min(n, (i + 1) * size)}`,
      startBar: i * size + 1,
      endBar: Math.min(n, (i + 1) * size),
    }));
  }
  // 8-bar phrases; a form like 36 bars (AABA with a 12-bar last A) folds the rest into the last
  const count = Math.floor(n / 8);
  const bounds = Array.from({ length: count }, (_, i) => [i * 8, i === count - 1 ? n : i * 8 + 8]);
  const phrases = bounds.map(([a, b]) => chordChanges.slice(a, b));
  const letters: string[] = [];
  const reps: string[][] = [];
  for (const p of phrases) {
    // Same letter if at least 6 of 8 bars start on the same chord as an earlier phrase
    const same = reps.findIndex(r => r.slice(0, 8).filter((bar, j) => bar.split(' ')[0] === p[j]?.split(' ')[0]).length >= 6);
    if (same >= 0) letters.push(String.fromCharCode(65 + same));
    else {
      reps.push(p);
      letters.push(String.fromCharCode(64 + reps.length));
    }
  }
  return letters.map((l, i) => ({ label: l, startBar: bounds[i][0] + 1, endBar: bounds[i][1] }));
}
