// The warm-up's tuner: which written note you're holding, and how many cents flat or sharp it is.
// No audio here, so it can be tested without a mic.

import { hzToMidi, nameOfPc } from './pitch';
import { writtenPc } from './player';
import { partOf } from './sessionParts';

/** Every warm-up gets a tuner, and so do long tones you added yourself. */
export const hasTuner = (item: Parameters<typeof partOf>[0]) => partOf(item) === 'warmup' || /\blong[- ]?tones?\b/i.test(item.topic);

/** Within this many cents counts as in tune (A = 440). */
export const IN_TUNE = 5;
/** The ends of the dial. */
export const DIAL = 50;

export type Reading = { note: string; cents: number };

export const isInTune = (r: Reading) => Math.abs(Math.round(r.cents)) <= IN_TUNE;

/** "In tune", "12 cents flat" */
export function tuningText(r: Reading): string {
  const n = Math.abs(Math.round(r.cents));
  return isInTune(r) ? 'In tune' : `${n} cents ${r.cents < 0 ? 'flat' : 'sharp'}`;
}

// The names on a sax's own fingering chart
const noteName = (pc: number) => nameOfPc(pc, pc === 1 || pc === 6);

/** Semitones from pitch class `pc` to `pitch`, the short way round (-6 to 6). */
const distance = (pitch: number, pc: number) => ((((pitch - pc + 6) % 12) + 12) % 12) - 6;

const CHANGE_MS = 120; // a new note shows once it has held this long, so a metronome click never does
const GAP_MS = 400; // a dropout shorter than this doesn't clear the dial
const EASE_MS = 120; // how quickly the needle follows
const STAY = 0.6; // semitones: a note bent past the halfway point keeps its name a little longer

/**
 * Turns a stream of pitches into a steady reading. Works by pitch class: a frame heard an octave
 * off still has the right name and the right cents.
 */
export class Tuner {
  private pc: number | null = null;
  private cents = 0;
  private recent: number[] = [];
  private heardAt = 0;
  private lastAt = 0;
  private next: { pc: number; since: number } | null = null;

  /** Feed one frame: a concert frequency, or null for no clear note. `now` is in ms. */
  push(hz: number | null, now: number): Reading | null {
    const dt = now - this.lastAt;
    this.lastAt = now;
    if (hz == null) {
      this.next = null;
      if (now - this.heardAt > GAP_MS) this.pc = null;
      return this.reading();
    }

    const pitch = hzToMidi(hz);
    if (this.pc === null || Math.abs(distance(pitch, this.pc)) > STAY) {
      const pc = ((Math.round(pitch) % 12) + 12) % 12;
      if (this.next?.pc !== pc) this.next = { pc, since: now };
      if (now - this.next.since < CHANGE_MS) {
        if (now - this.heardAt > GAP_MS) this.pc = null;
        return this.reading();
      }
      this.pc = pc;
      this.recent = [];
    }
    this.next = null;
    this.heardAt = now;

    // The middle of the last few frames drops a stray one; then ease towards it
    const cents = distance(pitch, this.pc) * 100;
    const fresh = this.recent.length === 0;
    this.recent = [...this.recent, cents].slice(-5);
    const middle = [...this.recent].sort((a, b) => a - b)[this.recent.length >> 1];
    this.cents = fresh ? middle : this.cents + (middle - this.cents) * (1 - Math.exp(-dt / EASE_MS));
    return this.reading();
  }

  private reading(): Reading | null {
    return this.pc === null ? null : { note: noteName(writtenPc(this.pc)), cents: this.cents };
  }
}
