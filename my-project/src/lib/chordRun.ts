// Scoring a tune step from the mic: roots, a guide-tone line or arpeggios, played over the
// chart with the click (no I/O, no audio here). Each chord asks for its notes while it lasts;
// a run is clean at CLEAN_RATIO of them (9 of 10), the same bar as the pattern coach.
//
// Notes are compared by name, in any octave: the chart gives names, not a register. Being in
// time is part of being right, since a note only counts while its chord is on.

import { pcOfName, writtenPcOf } from './pitch';
import { CLEAN_RATIO, MIN_PLAYED_RATIO, type HeardNote } from './runScore';
import type { ChordTools } from './tuneLadder';

export type ChordRunMode = 'roots' | 'guides' | 'arpeggios';

export type ChordTarget = {
  start: number; // beats from the start of the run
  beats: number; // how long the chord lasts
  pcs: number[]; // written pitch classes to play, in order
};

export type ChordRunScore = { right: number; total: number; ratio: number; played: boolean; clean: boolean };

// How early a note may come, in beats, and how long the mic takes to be sure of one, in seconds
const EARLY_BEATS = 0.25;
const MIC_DELAY = 0.15;

/**
 * Where in its bar each chord starts, in beats. `raw` is the catalog's bar ("D:min7 % G:7 %",
 * evenly spaced slots, "%" = still the same chord); without one that has the same number of
 * chords, they share the bar evenly.
 */
export function chordStarts(count: number, raw: string | undefined, beatsPerBar: number): number[] {
  const slots = (raw ?? '').split(/\s+/).filter(Boolean);
  const at = slots.flatMap((t, i) => (t === '%' ? [] : [(i * beatsPerBar) / slots.length]));
  return at.length === count ? at : Array.from({ length: count }, (_, i) => (i * beatsPerBar) / count);
}

/**
 * The notes a run asks for. `bars`: each bar's chords with their tones, [] where the last chord
 * carries on. An arpeggio asks for no more notes than fit as eighths while the chord lasts.
 */
export function chordTargets(
  bars: { tools: (ChordTools | undefined)[]; raw?: string }[],
  mode: ChordRunMode,
  beatsPerBar: number
): ChordTarget[] {
  const all = bars.flatMap((b, i) => {
    const starts = chordStarts(b.tools.length, b.raw, beatsPerBar);
    return b.tools.map((tool, k) => ({ start: i * beatsPerBar + starts[k], tool }));
  });
  const end = bars.length * beatsPerBar;
  return all.flatMap(({ start, tool }, i) => {
    const beats = (all[i + 1]?.start ?? end) - start;
    const names = !tool ? [] : mode === 'roots' ? [tool.root] : mode === 'guides' ? [tool.guide] : tool.tones.slice(0, Math.max(1, Math.floor(beats * 2)));
    const pcs = names.map(pcOfName).filter((p): p is number => p !== null);
    return pcs.length ? [{ start, beats, pcs }] : []; // "no chord" bars ask for nothing
  });
}

/** How many of `want` were played, in order (a longest common subsequence). */
function inOrder(want: number[], got: number[]): number {
  let row = new Array<number>(got.length + 1).fill(0);
  for (const w of want) {
    const next = [0];
    for (let j = 0; j < got.length; j++) next.push(w === got[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  return row[got.length];
}

/** Score one run at `bpm`. `heard`: concert notes, timed from the run's first beat. */
export function scoreChordRun(targets: ChordTarget[], heard: HeardNote[], bpm: number): ChordRunScore {
  const beat = 60 / bpm;
  let right = 0;
  let total = 0;
  let held: number | null = null; // the last chord's note, if it was right
  for (const t of targets) {
    total += t.pcs.length;
    const single = t.pcs.length === 1;
    // One note a chord has to land in the chord's first half (a beat at least)
    const length = single ? Math.max(Math.min(1, t.beats), t.beats / 2) : t.beats;
    const from = (t.start - EARLY_BEATS) * beat;
    const to = (t.start + length) * beat + MIC_DELAY;
    const got = heard.filter(h => h.at >= from && h.at < to).map(h => writtenPcOf(h.midi));
    let n = inOrder(t.pcs, got);
    // The same note as the last chord can be held over: the mic only reports it once
    if (single && !n && !got.length && held === t.pcs[0]) n = 1;
    right += n;
    held = single && n ? t.pcs[0] : null;
  }
  const ratio = total ? right / total : 0;
  const played = total > 0 && heard.length >= Math.ceil(targets.length * MIN_PLAYED_RATIO);
  return { right, total, ratio, played, clean: played && ratio >= CLEAN_RATIO };
}
