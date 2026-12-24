// Scoring one run of a pattern from the mic (no I/O, no audio here): which of the written notes
// you played, in order, and whether you held the tempo. A run is clean at CLEAN_RATIO of the
// notes right (9 of 10) with the tempo held; clean at the target tempo on two different days
// makes a key learned (the two-day rule in patternCoach.ts).

export const CLEAN_RATIO = 0.9;
// Held: your notes came within this share of the metronome's tempo
export const TEMPO_TOLERANCE = 0.08;
// Fewer notes than this share of the pattern: you didn't really play it (no score, no miss)
export const MIN_PLAYED_RATIO = 0.4;

export type HeardNote = { midi: number; at: number }; // concert MIDI, seconds from the run's first beat

export type RunScore = {
  right: number; // notes played in order
  total: number; // notes in the pattern
  ratio: number;
  playedBpm: number | null; // from the onsets of the notes you got right
  tempoHeld: boolean;
  played: boolean; // false: too few notes to count the run
  clean: boolean;
};

/**
 * The notes you got right, in order: the longest common subsequence of the pattern and what was
 * heard, with an octave off counted as right (the mic can jump an octave on a low note).
 * Returns the matched pairs (pattern index, heard index).
 */
export function matchNotes(expected: number[], heard: number[]): [number, number][] {
  const same = (a: number, b: number) => a === b || Math.abs(a - b) === 12;
  const n = expected.length;
  const m = heard.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) L[i][j] = same(expected[i], heard[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (same(expected[i], heard[j])) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Which of the pattern's notes (by index) were heard, in order. */
export function rightNotes(expected: number[], heard: number[]): Set<number> {
  return withRepeats(expected, matchNotes(expected, heard));
}
function withRepeats(expected: number[], pairs: [number, number][]): Set<number> {
  // A repeated note is reported by the mic once if it's tongued without a gap: count the repeat too
  const got = new Set(pairs.map(([i]) => i));
  for (let i = 1; i < expected.length; i++) if (expected[i] === expected[i - 1] && got.has(i - 1)) got.add(i);
  return got;
}

/** Score one run. `notesPerBeat`: 2 for eighths, 1 for quarters. */
export function scoreRun(expected: number[], heard: HeardNote[], bpm: number, notesPerBeat: number): RunScore {
  const total = expected.length;
  const pairs = matchNotes(
    expected,
    heard.map(h => h.midi)
  );
  const right = withRepeats(expected, pairs).size;
  const ratio = total ? right / total : 0;
  const played = heard.length >= Math.ceil(total * MIN_PLAYED_RATIO);

  // Tempo: a straight line through (pattern index, onset time) of the matched notes. Its slope
  // is seconds per note; the metronome's is 60 / bpm / notesPerBeat.
  let playedBpm: number | null = null;
  if (pairs.length >= 3) {
    const xs = pairs.map(([i]) => i);
    const ys = pairs.map(([, j]) => heard[j].at);
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0;
    let den = 0;
    for (let k = 0; k < xs.length; k++) {
      num += (xs[k] - mx) * (ys[k] - my);
      den += (xs[k] - mx) ** 2;
    }
    const slope = den ? num / den : 0;
    if (slope > 0) playedBpm = Math.round(60 / (slope * notesPerBeat));
  }
  const tempoHeld = playedBpm != null && Math.abs(playedBpm - bpm) / bpm <= TEMPO_TOLERANCE;
  return { right, total, ratio, playedBpm, tempoHeld, played, clean: played && ratio >= CLEAN_RATIO && tempoHeld };
}

/** "9 of 10 notes · tempo held" for the card. */
export function scoreText(s: RunScore): string {
  if (!s.played) return "Didn't catch enough notes to score that one.";
  const notes = `${s.right} of ${s.total} notes`;
  const tempo = s.playedBpm == null ? 'tempo unclear' : s.tempoHeld ? 'tempo held' : s.playedBpm > 0 ? `tempo drifted (about ${s.playedBpm})` : 'tempo unclear';
  return `${notes} · ${tempo}`;
}
