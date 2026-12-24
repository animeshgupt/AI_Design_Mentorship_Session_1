// Hearing the note you play on the horn: pitch detection from the mic, and turning a concert
// pitch into the player's written note. No audio here, so it can be tested without a mic.
//
// Detection is McLeod's normalised square difference (NSDF): it finds the period of a sound
// even when, as on a sax, the overtones are louder than the fundamental. Octave mistakes don't
// matter here: answers are compared by pitch class (any octave of F# is F#). The tuner needs cents,
// not just the note, so it sharpens the answer with refinePitch.

import { horn, writtenPc } from './player';

/** Concert MIDI note number for a frequency (A4 = 440 Hz = 69), not rounded. */
export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);

/** The player's written pitch class (C = 0) for a concert MIDI note. */
export const writtenPcOf = (concertMidi: number) => writtenPc(Math.round(concertMidi));

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** Pitch class of a note name like "F#", "Bb" or "C", or null. */
export function pcOfName(name: string): number | null {
  const m = /^([A-G])(##|#|bb|b)?$/.exec(name.trim());
  if (!m) return null;
  const acc = ({ '#': 1, '##': 2, b: -1, bb: -2 } as Record<string, number>)[m[2] ?? ''] ?? 0;
  return (((NATURAL[m[1]] + acc) % 12) + 12) % 12;
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** A pitch class's name, with sharps or flats. */
export const nameOfPc = (pc: number, sharps = false) => (sharps ? SHARP_NAMES : FLAT_NAMES)[((pc % 12) + 12) % 12];

export type PitchOptions = { minHz?: number; maxHz?: number; minRms?: number; clarity?: number };

/**
 * The pitch of one frame of audio in Hz, or null when it's too quiet or not a clear note.
 * Defaults cover the player's horn from low Bb to altissimo (up to ~1100 Hz on alto).
 */
export function detectPitch(buf: Float32Array, sampleRate: number, opts: PitchOptions = {}): number | null {
  const { minHz = horn().minHz, maxHz = 1400, minRms = 0.01, clarity = 0.8 } = opts;
  const n = buf.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += buf[i] * buf[i];
  if (Math.sqrt(energy / n) < minRms) return null;

  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(n - 2, Math.ceil(sampleRate / minHz));
  if (maxLag <= minLag) return null;

  // NSDF over the lags that matter, plus one either side for the peak fit
  const nsdf = new Float32Array(maxLag + 2);
  for (let tau = minLag - 1; tau <= maxLag + 1; tau++) nsdf[tau] = nsdfAt(buf, tau);

  // The peaks between zero crossings; the first one close to the highest is the period
  const peaks: number[] = [];
  let tau = minLag;
  // Skip the lobe around lag 0 (it is falling at short lags)
  while (tau <= maxLag && nsdf[tau] > 0 && nsdf[tau] <= nsdf[tau - 1]) tau++;
  let best = -1;
  for (; tau <= maxLag; tau++) {
    if (nsdf[tau] > 0 && nsdf[tau] >= nsdf[tau - 1] && nsdf[tau] > nsdf[tau + 1]) {
      peaks.push(tau);
      if (best < 0 || nsdf[tau] > nsdf[best]) best = tau;
    }
  }
  if (best < 0 || nsdf[best] < clarity) return null;
  const threshold = nsdf[best] * 0.9;
  const period = peaks.find(p => nsdf[p] >= threshold) ?? best;

  return sampleRate / (period + peakShift(nsdf[period - 1], nsdf[period], nsdf[period + 1]));
}

/** The normalised square difference at one lag: 1 when the sound repeats exactly after `tau` samples. */
function nsdfAt(buf: Float32Array, tau: number): number {
  let acf = 0;
  let m = 0;
  for (let i = 0; i + tau < buf.length; i++) {
    const a = buf[i];
    const b = buf[i + tau];
    acf += a * b;
    m += a * a + b * b;
  }
  return m > 0 ? (2 * acf) / m : 0;
}

/** Where a peak really is, between samples: a parabola through it and its neighbours. */
function peakShift(a: number, b: number, c: number): number {
  const denom = a - 2 * b + c;
  return denom !== 0 ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / denom)) : 0;
}

/**
 * A detected pitch, exact enough for a tuner. A high note's period is only some 50 samples, where a
 * tenth of a sample is already 3 cents. Measuring 2, 4, 8… periods at once divides that error.
 */
export function refinePitch(buf: Float32Array, sampleRate: number, hz: number): number {
  let period = sampleRate / hz;
  for (let k = 2; k * period < buf.length / 2; k *= 2) {
    const middle = Math.round(k * period);
    const reach = Math.max(2, Math.min(k, Math.floor(period / 4)));
    let peak = middle;
    let top = -Infinity;
    for (let tau = middle - reach; tau <= middle + reach; tau++) {
      const v = nsdfAt(buf, tau);
      if (v > top) [top, peak] = [v, tau];
    }
    period = (peak + peakShift(nsdfAt(buf, peak - 1), top, nsdfAt(buf, peak + 1))) / k;
  }
  return sampleRate / period;
}

/**
 * Turns a stream of per-frame pitches into notes: a note counts once it has held steady for
 * `hold` frames in a row, and only once until there is silence or a different note.
 */
export class NoteListener {
  private last: number | null = null;
  private count = 0;
  private reported: number | null = null;
  constructor(private hold = 4) {}

  /** Feed one frame (a concert frequency or null). Returns a new concert MIDI note, or null. */
  push(hz: number | null): number | null {
    if (hz == null) {
      this.last = null;
      this.count = 0;
      this.reported = null;
      return null;
    }
    const midi = Math.round(hzToMidi(hz));
    if (midi === this.last) this.count++;
    else {
      this.last = midi;
      this.count = 1;
    }
    if (this.count >= this.hold && this.reported !== midi) {
      this.reported = midi;
      return midi;
    }
    return null;
  }

  /**
   * Start counting afresh (after an answer, or after the app played something). A note still
   * being held from before doesn't count again: it has to stop, or change, first.
   */
  reset() {
    this.count = 0;
    this.reported = this.last;
  }
}
