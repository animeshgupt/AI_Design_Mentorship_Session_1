// Chords typed by a person (or drafted by the coach) in lead-sheet symbols — "Cm7", "F7b9",
// "Bbmaj7", "Dm7b5" — turned into the Harte bar strings the tune tools use ("C:min7 % % %").
// Client-safe.

import { writtenChord } from './chords';

const QUALITY: [RegExp, string][] = [
  [/^(|maj|M)$/, 'maj'],
  [/^(maj7|M7|Δ7?|\^7?)$/, 'maj7'],
  [/^(maj9|M9|Δ9)$/, 'maj9'],
  [/^(6|maj6|M6|69|6\/9)$/, 'maj6'],
  [/^(m|min|-)$/, 'min'],
  [/^(m7|min7|-7)$/, 'min7'],
  [/^(m9|min9|-9|m11|min11|-11)$/, 'min9'],
  [/^(m6|min6|-6)$/, 'min6'],
  [/^(m\(?maj7\)?|mM7|-maj7|-Δ7?)$/, 'minmaj7'],
  [/^(m7b5|min7b5|-7b5|ø7?|h7?)$/, 'hdim7'],
  [/^(dim|°|o)$/, 'dim'],
  [/^(dim7|°7|o7)$/, 'dim7'],
  [/^(aug|\+)$/, 'aug'],
  [/^7$/, '7'],
  [/^9$/, '9'],
  [/^13$/, '7(13)'],
  [/^11$/, 'sus4(b7)'],
  [/^(7sus4?|sus7|9sus4?)$/, 'sus4(b7)'],
  [/^sus4?$/, 'sus4'],
  [/^7alt$/, '7(b9,#9)'],
  [/^7\(?(b9|#9|#11|b13|#5|b5)\)?$/, '7($1)'],
];

/** One lead-sheet symbol → concert Harte ("Bbm7" → "Bb:min7"); null if it can't be read. */
export function symbolToHarte(symbol: string): string | null {
  const m = /^([A-G])([#b♯♭]?)(.*?)(?:\/[A-G][#b]?)?$/.exec(symbol.trim());
  if (!m) return null;
  const root = m[1] + m[2].replace('♯', '#').replace('♭', 'b');
  const q = m[3].trim();
  for (const [re, harte] of QUALITY) {
    if (re.test(q)) {
      const h = `${root}:${q.replace(re, harte)}`;
      return writtenChord(h) ? h : null;
    }
  }
  return null;
}

/** A bar of symbols ("Fm7 Bb7") → a Harte bar string, beats split evenly ("F:min7 % Bb:7 %"). */
export function barToHarte(bar: string, beatsPerBar = 4): string | null {
  const symbols = bar.trim().split(/\s+/).filter(s => s && s !== '%');
  if (!symbols.length) return null;
  const harte = symbols.map(symbolToHarte);
  if (harte.some(h => !h) || symbols.length > beatsPerBar) return null;
  const tokens: string[] = Array(beatsPerBar).fill('%');
  harte.forEach((h, i) => (tokens[Math.floor((i * beatsPerBar) / harte.length)] = h!));
  return tokens.join(' ');
}

export type ChordSheet = { bars: string[]; labels: { bar: number; label: string }[] }; // bar: 1-based

/**
 * Text entry: one bar per "|", a section label in brackets where a section starts.
 * "[A] Am7 | Am7 | Cm7 | Cm7 |  [B] Fm7 | Bb7 | Ebmaj7 | Ebmaj7 |"
 */
export function parseChordText(text: string): ChordSheet {
  const bars: string[] = [];
  const labels: ChordSheet['labels'] = [];
  for (const raw of text.split('|')) {
    let seg = raw.replace(/\s+/g, ' ').trim();
    const lm = /^\[([^\]]+)\]\s*/.exec(seg);
    if (lm) {
      labels.push({ bar: bars.length + 1, label: lm[1].trim() });
      seg = seg.slice(lm[0].length).trim();
    }
    if (seg) bars.push(seg);
  }
  return { bars, labels };
}

export function chordText(sheet: ChordSheet): string {
  return sheet.bars
    .map((b, i) => {
      const label = sheet.labels.find(l => l.bar === i + 1);
      return `${label ? `${i ? '\n' : ''}[${label.label}] ` : ''}${b}`;
    })
    .join(' | ')
    .concat(' |');
}

/** Bars that can't be read (1-based), for highlighting. */
export function badBars(sheet: ChordSheet, beatsPerBar = 4): number[] {
  return sheet.bars.map((b, i) => (barToHarte(b, beatsPerBar) ? 0 : i + 1)).filter(Boolean);
}
