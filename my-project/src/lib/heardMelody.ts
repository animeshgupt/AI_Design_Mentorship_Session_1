// The melody as it was played on a recording: the transcriber hears notes in seconds
// (transcriber/), and this puts them on the recording's own bar lines, which the app already has.
// Everything is at concert pitch. Client-safe.

import { chordStarts } from './chordRun';
import { writtenChord } from './chords';
import { pcOfName } from './pitch';
import { concertPc } from './player';

export type HeardNote = { start: number; end: number; midi: number }; // seconds
/** `at`: beats from the first bar of the form (below 0 = the pickup). */
export type MelodyNote = { at: number; beats: number; midi: number };

const FAST_BEAT = 0.32; // seconds, about 190 bpm: past that, nothing shorter than an eighth
const LEAP = 13; // semitones from the notes around it: a stray from the band
const EDGE = 0.14; // beats: a note this early belongs to the beat that follows

// The ways a beat is split, and what each costs over the plain ones, so jitter doesn't write a rhythm
// nobody played. A lone offbeat is an eighth anywhere from straight to fully swung.
const SPLITS: { at: number[]; cost: number; fine?: boolean }[] = [
  { at: [0], cost: 0 },
  { at: [0.5], cost: 0.008 },
  { at: [0, 0.5], cost: 0.01 },
  { at: [0, 1 / 3, 2 / 3], cost: 0.035, fine: true },
  { at: [1 / 3, 2 / 3], cost: 0.05, fine: true },
  { at: [0, 0.75], cost: 0.035, fine: true },
  { at: [0, 0.25, 0.5], cost: 0.045, fine: true },
  { at: [0, 0.5, 0.75], cost: 0.045, fine: true },
  { at: [0, 0.25, 0.5, 0.75], cost: 0.05, fine: true },
];

const offbeatMiss = (f: number) => Math.max(0, 0.5 - f, f - 0.68);

/** Where notes at these places in a beat (0 to 1) are written. More notes than fit: the first ones. */
function split(places: number[], fine: boolean): number[] {
  let best: { cost: number; at: number[] } | null = null;
  for (const s of SPLITS) {
    if (s.at.length < places.length || (s.fine && !fine)) continue;
    let from = 0;
    let cost = s.cost;
    const at: number[] = [];
    for (const [i, f] of places.entries()) {
      const last = s.at.length - (places.length - i); // leave room for the ones after it
      let pick = from;
      let miss = Infinity;
      for (let k = from; k <= last; k++) {
        const d = s.at[k] === 0.5 && s.at.length <= 2 ? offbeatMiss(f) : Math.abs(f - s.at[k]);
        if (d < miss) [pick, miss] = [k, d];
      }
      cost += 3 * miss * miss;
      at.push(s.at[pick]);
      from = pick + 1;
    }
    if (!best || cost < best.cost) best = { cost, at };
  }
  return best ? best.at : split(places.slice(0, fine ? 4 : 2), fine);
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Without the bass or piano notes that slip through while the horn rests. */
function withoutStrays(notes: HeardNote[]): HeardNote[] {
  return notes.filter((n, i) => {
    const around = notes.slice(Math.max(0, i - 6), i + 7).map(x => x.midi);
    return Math.abs(n.midi - median(around)) < LEAP;
  });
}

/** Seconds → beats from bar `first`, along the recording's own bar lines. */
function beatOf(time: number, bars: number[], first: number, beatsPerBar: number): number {
  let i = bars.findLastIndex(b => b <= time);
  i = Math.min(Math.max(i, 0), bars.length - 2);
  return (i - first + (time - bars[i]) / (bars[i + 1] - bars[i])) * beatsPerBar;
}

/** The small shift (seconds) that puts most notes on a beat, or next best an offbeat. */
function fineTune(notes: HeardNote[], bars: number[], beatsPerBar: number): number {
  const beat = (bars[bars.length - 1] - bars[0]) / ((bars.length - 1) * beatsPerBar);
  const farthest = Math.min(0.2, beat * 0.3); // more would turn beats into offbeats
  let best = 0;
  let most = -1;
  for (let shift = -farthest; shift <= farthest; shift += 0.01) {
    const on = notes.reduce((n, x) => {
      const at = beatOf(x.start + shift, bars, 0, beatsPerBar);
      const f = at - Math.floor(at);
      const near = (miss: number) => Math.exp(-((miss / 0.08) ** 2));
      return n + Math.max(near(Math.min(f, 1 - f)), 0.7 * near(offbeatMiss(f)));
    }, 0);
    const score = on * (1 - 0.1 * (Math.abs(shift) / farthest));
    if (score > most) [best, most] = [shift, score];
  }
  return best;
}

/**
 * Heard notes → notes on the page. `bars`: where each bar starts, in the same seconds as the notes, one
 * more than there are bars; `first`: which of them is bar 1 of the form.
 */
export function placeNotes(heard: HeardNote[], bars: number[], first: number, beatsPerBar: number): MelodyNote[] {
  const notes = withoutStrays(heard).filter(n => n.start >= bars[0] - 0.1 && n.start < bars[bars.length - 1]);
  if (!notes.length) return [];
  const fine = (bars[bars.length - 1] - bars[0]) / ((bars.length - 1) * beatsPerBar) > FAST_BEAT;
  const shift = fineTune(notes, bars, beatsPerBar);
  const beat = (t: number) => beatOf(t + shift, bars, first, beatsPerBar);

  const byBeat = new Map<number, HeardNote[]>();
  for (const n of notes) {
    const b = Math.floor(beat(n.start) + EDGE);
    byBeat.set(b, [...(byBeat.get(b) ?? []), n]);
  }
  const placed: MelodyNote[] = [];
  for (const [b, all] of [...byBeat].sort(([a], [c]) => a - c)) {
    // More notes than a beat can hold: the shortest are ornaments or slips
    const room = fine ? 4 : 2;
    const kept = all.length > room ? [...all].sort((x, y) => y.end - y.start - (x.end - x.start)).slice(0, room).sort((x, y) => x.start - y.start) : all;
    const at = split(kept.map(n => beat(n.start) - b), fine);
    kept.forEach((n, i) => placed.push({ at: b + at[i], beats: beat(n.end) - beat(n.start), midi: n.midi }));
  }
  // Held to the next note, or to the end of the eighth it stops in when a real rest follows
  return placed.map((n, i) => {
    const next = placed[i + 1]?.at ?? Infinity;
    const until = Math.max(n.at + 0.5, Math.ceil((n.at + n.beats) * 2 - 0.4) / 2);
    return { ...n, beats: next - until < 0.75 ? next - n.at : until - n.at };
  });
}

// ---------- which part of the file is which bar ----------

const LOW = 48; // C3 to B5: where the chords are
const PITCHES = 36;
const HOP = 0.1; // seconds
const RATE = 5500; // enough for B5
const FARTHEST = 30; // seconds between the file's start and the video's
const FITS = 0.08; // on real trios, other tunes reached 0.06 and the right one 0.10 to 0.22

/** How much of each pitch class sounds, every HOP seconds. */
function chroma(samples: Float32Array, sampleRate: number): Float32Array[] {
  const block = Math.max(1, Math.round(sampleRate / RATE));
  const rate = sampleRate / block;
  const low = new Float32Array(Math.floor(samples.length / block));
  for (let i = 0; i < low.length; i++) {
    let sum = 0;
    for (let k = 0; k < block; k++) sum += samples[i * block + k];
    low[i] = sum / block;
  }
  const size = Math.round(rate * 2 * HOP);
  const fade = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const turns = Array.from({ length: PITCHES }, (_, p) => 2 * Math.cos((2 * Math.PI * 440 * 2 ** ((LOW + p - 69) / 12)) / rate));
  const out: Float32Array[] = [];
  for (let from = 0; from + size <= low.length; from += Math.round(rate * HOP)) {
    const frame = new Float32Array(12);
    for (let p = 0; p < PITCHES; p++) {
      let a = 0;
      let b = 0;
      for (let i = 0; i < size; i++) {
        const c = low[from + i] * fade[i] + turns[p] * a - b;
        b = a;
        a = c;
      }
      frame[p % 12] += Math.sqrt(Math.max(0, a * a + b * b - turns[p] * a * b));
    }
    const total = frame.reduce((n, x) => n + x, 0) || 1;
    out.push(frame.map(x => x / total));
  }
  return out;
}

export type FileMatch = {
  offset: number; // the video's time 0 in the file, in seconds
  sure: boolean; // the chords fit: it's this recording, not another one
};

/** Finds where a file sits against the video its bars were timed on, by the chords they both play. */
export function matchFile(
  samples: Float32Array,
  sampleRate: number,
  timing: { bars: number[]; end: number; chords: string[]; beatsPerBar: number }
): FileMatch | null {
  const frames = chroma(samples, sampleRate);
  // Running totals, so any stretch is two lookups
  const sums = [new Float64Array(12)];
  frames.forEach(f => sums.push(sums[sums.length - 1].map((x, pc) => x + f[pc])));

  const spans: { from: number; to: number; tones: number[] }[] = [];
  let tones: number[] = [];
  timing.bars.forEach((start, i) => {
    const length = (timing.bars[i + 1] ?? timing.end) - start;
    const names = (timing.chords[i] ?? '').split(/\s+/).filter(t => t && t !== '%');
    const starts = chordStarts(names.length, undefined, timing.beatsPerBar).map(b => b / timing.beatsPerBar);
    if (!names.length || starts[0] > 0) spans.push({ from: start, to: start + length * (starts[0] ?? 1), tones });
    names.forEach((name, k) => {
      tones = (writtenChord(name)?.tones ?? []).flatMap(t => pcOfName(t) ?? []).map(concertPc);
      spans.push({ from: start + length * starts[k], to: start + length * (starts[k + 1] ?? 1), tones });
    });
  });
  const known = spans.filter(s => s.tones.length);
  if (known.length < 4) return null;

  const scoreAt = (offset: number) => {
    let score = 0;
    let used = 0;
    for (const s of known) {
      const a = Math.round((s.from + offset) / HOP);
      const b = Math.round((s.to + offset) / HOP);
      if (a < 0 || b > frames.length || b <= a) continue;
      const share = s.tones.reduce((n, pc) => n + sums[b][pc] - sums[a][pc], 0);
      score += share - ((b - a) * s.tones.length) / 12; // over what chance gives
      used += b - a;
    }
    return { score: used ? score / used : 0, used };
  };
  const all = known.reduce((n, s) => n + (s.to - s.from) / HOP, 0);
  const tried: { offset: number; score: number }[] = [];
  for (let step = -FARTHEST / HOP; step <= FARTHEST / HOP; step++) {
    const { score, used } = scoreAt(step * HOP);
    if (used > all * 0.6) tried.push({ offset: step * HOP, score });
  }
  if (!tried.length) return null; // a different take, or only part of it
  const best = tried.reduce((a, b) => (b.score > a.score ? b : a));
  return { offset: best.offset, sure: best.score > FITS };
}

// ---------- fixing it ----------

const isThird = (t: number) => Math.abs(t * 4 - Math.round(t * 4)) > 0.01;
/** Whether a beat is written in triplets: some note in it starts on a third. */
export const inThirds = (notes: MelodyNote[], beat: number) =>
  notes.some(n => isThird(n.at) && Math.floor(n.at) === beat);

export type Fix = 'up' | 'down' | 'earlier' | 'later' | 'remove' | 'add';

/** One change to one note. Notes never overlap: the one before makes room. */
export function fixNote(notes: MelodyNote[], index: number, fix: Fix): { notes: MelodyNote[]; index: number | null } {
  const note = notes[index];
  if (!note) return { notes, index: null };
  const change = (n: MelodyNote) => ({ notes: notes.map((x, i) => (i === index ? n : x)), index });
  switch (fix) {
    case 'up':
      return change({ ...note, midi: note.midi + 1 });
    case 'down':
      return change({ ...note, midi: note.midi - 1 });
    case 'remove':
      return { notes: notes.filter((_, i) => i !== index), index: notes.length > 1 ? Math.min(index, notes.length - 2) : null };
    case 'add': {
      // Half of a longer note, or the space after it
      const half = Math.max(0.5, Math.floor(note.beats) / 2);
      const room = (notes[index + 1]?.at ?? Infinity) - note.at;
      if (room < half + 0.5) return { notes, index };
      const next = { at: note.at + half, beats: note.beats > half ? note.beats - half : 0.5, midi: note.midi };
      return { notes: [...notes.slice(0, index), { ...note, beats: half }, next, ...notes.slice(index + 1)], index: index + 1 };
    }
    case 'earlier':
    case 'later': {
      // To the next eighth that way (a third, in a beat that's in triplets), and never onto its neighbour
      const places = [-1, 0, 1].flatMap(d => {
        const beat = Math.floor(note.at + 0.01) + d;
        return inThirds(notes, beat) ? [beat, beat + 1 / 3, beat + 2 / 3] : [beat, beat + 0.5];
      });
      const at = fix === 'later' ? places.find(p => p > note.at + 0.01) : places.findLast(p => p < note.at - 0.01);
      if (at === undefined) return { notes, index };
      const before = notes[index - 1];
      const after = notes[index + 1];
      if ((before && at <= before.at) || (after && at >= after.at)) return { notes, index };
      const end = Math.min(after?.at ?? Infinity, Math.max(note.at + note.beats, at + 0.5));
      return {
        index,
        notes: notes.map((x, i) =>
          i === index ? { ...x, at, beats: end - at } : i === index - 1 && (x.at + x.beats > at || x.at + x.beats === note.at) ? { ...x, beats: at - x.at } : x
        ),
      };
    }
  }
}
