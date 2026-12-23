// Chord symbols for the tune tools: concert Harte shorthand from the datasets ("Bb:min7",
// "F:7(b9)", "Db:maj7/3") → a readable written-pitch symbol for the player's horn ("Gm7" on alto), plus the
// chord tones and guide tones (3rd and 7th) spelled in written pitch. Client-safe.

import { spellFormula, type Accidentals } from './notation';
import { player } from './player';

type Shape = { suffix: string; formula: string };

// Harte quality → jazz suffix and chord-tone formula. Extensions in parentheses are shown
// but don't change the tones (guide tones come from the 7th chord underneath).
const SHAPES: Record<string, Shape> = {
  maj: { suffix: '', formula: '1 3 5' },
  min: { suffix: 'm', formula: '1 b3 5' },
  dim: { suffix: '°', formula: '1 b3 b5' },
  aug: { suffix: '+', formula: '1 3 #5' },
  maj7: { suffix: 'maj7', formula: '1 3 5 7' },
  '7': { suffix: '7', formula: '1 3 5 b7' },
  min7: { suffix: 'm7', formula: '1 b3 5 b7' },
  hdim7: { suffix: 'ø7', formula: '1 b3 b5 b7' },
  dim7: { suffix: '°7', formula: '1 b3 b5 6' },
  minmaj7: { suffix: 'm(maj7)', formula: '1 b3 5 7' },
  maj6: { suffix: '6', formula: '1 3 5 6' },
  '6': { suffix: '6', formula: '1 3 5 6' },
  min6: { suffix: 'm6', formula: '1 b3 5 6' },
  '9': { suffix: '9', formula: '1 3 5 b7' },
  maj9: { suffix: 'maj9', formula: '1 3 5 7' },
  min9: { suffix: 'm9', formula: '1 b3 5 b7' },
  sus4: { suffix: 'sus4', formula: '1 4 5' },
  sus2: { suffix: 'sus2', formula: '1 2 5' },
};

export type WrittenChord = {
  symbol: string; // written pitch, e.g. "Gm7(b5)"
  tones: string[]; // chord tones, written
  guideTones: string[]; // 3rd and 7th (or 6th), written; empty for triads
};

// "(3,5,b7,b9)" — a chord spelled by degrees. Read the triad/7th it contains.
function shapeFromDegrees(degrees: string[]): Shape {
  const has = (d: string) => degrees.includes(d);
  const third = has('b3') ? 'b3' : '3';
  const fifth = has('b5') ? 'b5' : has('#5') ? '#5' : '5';
  const seventh = has('b7') ? 'b7' : has('7') ? '7' : has('bb7') || has('6') ? '6' : '';
  const formula = ['1', third, fifth, seventh].filter(Boolean).join(' ');
  const quality =
    third === 'b3' && fifth === 'b5' && seventh === 'b7'
      ? 'ø7'
      : third === 'b3'
        ? seventh === 'b7'
          ? 'm7'
          : 'm'
        : seventh === 'b7'
          ? '7'
          : seventh === '7'
            ? 'maj7'
            : '';
  const extras = degrees.filter(d => /^[b#]?(9|11|13)$/.test(d));
  return { suffix: quality + (extras.length ? `(${extras.join(',')})` : ''), formula };
}

const cache = new Map<string, WrittenChord | null>();

/** One concert Harte chord → written symbol and tones. Null if it can't be read. */
export function writtenChord(harte: string, prefer?: Accidentals): WrittenChord | null {
  const key = `${player().instrument}|${harte}|${prefer ?? ''}`;
  if (cache.has(key)) return cache.get(key)!;
  const result = parse(harte, prefer);
  cache.set(key, result);
  return result;
}

function parse(harte: string, prefer?: Accidentals): WrittenChord | null {
  const m = /^([A-G][#b]?)(?::([^/]*))?(?:\/.*)?$/.exec(harte.trim());
  if (!m) return null;
  const [, root, rawQuality = 'maj'] = m;
  let shape: Shape;
  const degrees = /^\(([^)]*)\)$/.exec(rawQuality);
  if (degrees) shape = shapeFromDegrees(degrees[1].split(',').map(s => s.trim()));
  else {
    const qm = /^([a-z0-9]+)?(\((.*)\))?$/.exec(rawQuality);
    const base = SHAPES[qm?.[1] ?? 'maj'];
    if (!base) return null;
    shape = { suffix: base.suffix + (qm?.[3] ? `(${qm[3]})` : ''), formula: base.formula };
  }
  const spelled = spellFormula(root, shape.formula, prefer);
  if (!spelled) return null;
  const steps = shape.formula.split(' ');
  const guideTones = steps
    .map((s, i) => (/^b?3$|^b?7$|^6$/.test(s) ? spelled.names[i] : null))
    .filter((n): n is string => !!n);
  return {
    symbol: spelled.writtenRoot + shape.suffix,
    tones: spelled.names,
    guideTones: steps.length > 3 ? guideTones : [],
  };
}

/** A bar's chords ("A:min7 D:7") as written symbols ("F#m7 B7"); unreadable ones kept as-is. */
export function writtenBar(bar: string): string[] {
  return bar
    .split(/\s+/)
    .filter(t => t && t !== '%')
    .map(t => writtenChord(t)?.symbol ?? t);
}
