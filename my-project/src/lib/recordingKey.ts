// Which key a recording is in, read off its timed chords (data/tunes/timings). The one place that
// works it out: the tunes catalog is kept in the key of each tune's first timed recording, the one the
// player opens with, and tests/recordingKey.test.ts checks that with this. Client-safe.

import { pcOfName } from './pitch';

const mod12 = (n: number) => ((n % 12) + 12) % 12;
const tokens = (bar: string | undefined) => (bar ?? '').split(/\s+/).filter(t => t && t !== '%');
const rootPc = (chord: string | undefined) => pcOfName(/^[A-G][#b]?/.exec(chord ?? '')?.[0] ?? '');

/** Major, minor or dominant: enough to tell whether two chords do the same job. */
const quality = (chord: string) => (/:(min|hdim|dim)/.test(chord) ? 'm' : /:(7|9|13|\(3,.*b7)/.test(chord) ? '7' : 'M');

/** The chords in order, holds and repeats left out, as pitch class and quality. */
function progression(bars: string[]): { pc: number; quality: string }[] {
  const out: { pc: number; quality: string }[] = [];
  for (const chord of bars.flatMap(tokens)) {
    const pc = rootPc(chord);
    const last = out.at(-1);
    if (pc !== null && !(last?.pc === pc && last.quality === quality(chord))) out.push({ pc, quality: quality(chord) });
  }
  return out;
}

/**
 * How a recording sits against the catalog's changes: `shift`, how many semitones it is above them
 * (recordings of one tune are in many keys), and `fit`, the share of bars that play the same chord then.
 * The key comes from the chord moves both share, wherever they fall, since a head can be marked a bar
 * early or played at half time; `fit` counts the bars exactly where they stand, unless they agree
 * better a bar or two over: `offset`, how far on in the form the recording's first bar is.
 */
export function matchRecording(catalog: string[], recorded: string[]): { shift: number; fit: number; offset: number } {
  const moves = (chords: ReturnType<typeof progression>, up: number) => {
    const count = new Map<string, number>();
    chords.slice(1).forEach((c, i) => {
      const move = `${mod12(chords[i].pc + up)}${chords[i].quality}>${mod12(c.pc + up)}${c.quality}`;
      count.set(move, (count.get(move) ?? 0) + 1);
    });
    return count;
  };
  const theirs = moves(progression(recorded), 0);
  const home = progression(catalog);
  let shift = 0;
  let most = 0;
  for (let up = 0; up < 12; up++) {
    const shared = [...moves(home, up)].reduce((n, [move, times]) => n + Math.min(times, theirs.get(move) ?? 0), 0);
    if (shared > most) [shift, most] = [up, shared]; // the catalog's own key wins a tie
  }
  const fitAt = (offset: number) => {
    let same = 0;
    let compared = 0;
    catalog.forEach((bar, i) => {
      const a = rootPc(tokens(bar)[0]);
      const b = rootPc(tokens(recorded[i - offset])[0]);
      if (a === null || b === null) return;
      compared++;
      if (mod12(a + shift) === b) same++;
    });
    return compared ? same / compared : 0;
  };
  const fits = [0, 1, -1, 2, -2].map(offset => ({ offset, fit: fitAt(offset) }));
  const [here] = fits;
  const best = fits.reduce((a, b) => (b.fit > a.fit ? b : a));
  return { shift, ...(here.fit < 0.5 && best.fit >= 0.5 ? best : here) };
}
