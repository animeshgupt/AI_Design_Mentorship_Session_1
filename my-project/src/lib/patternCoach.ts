// Pattern coach: today's pattern written out in any key, the keys to work through, and how a
// pattern rung is paced over sessions. Pure functions (no I/O), shared by the session player,
// the goals route, the brief and log-session.
//
// A rung (one pattern on the item's ladder) is learned when all 12 keys have reached the
// pattern's target tempo, played clean. Each session: a short RECAP in a key already learned,
// then NEW work in the next few keys (circle of 4ths from where you are). At most
// NEW_KEYS_PER_DAY new keys a day per item.

import { addDays, daysBetween, localDateKey } from './dates';
import { getConcept, getPattern, ladderFor, library, type Concept } from './library';
import { player, soundingMidi, type Instrument } from './player';
import {
  concertNameFor,
  keyAccidentals,
  parseTechniqueItem,
  shownTitle,
  titleKey,
  tuneOfTitle,
  noteAt,
  notePosition,
  progressionRoots,
  spellFormula,
  writtenKeyName,
  type NotationData,
  type NotationLine,
  type NotationNote,
} from './notation';

// New keys a session ramp from START up to MAX as they stick (see nextRamp); never more than
// NEW_KEYS_PER_DAY in a day.
export const NEW_KEYS_START = 2;
export const NEW_KEYS_MAX = 4;
export const NEW_KEYS_PER_DAY = 4;
// A key is learned once it's clean at target on CLEAN_DAYS different days ("almost" after the first)
export const CLEAN_DAYS = 2;
// Learned keys come back as a recap: the next session, then after 3, 7 and 21 days
export const RECAP_INTERVALS = [1, 3, 7, 21];
export const KEYS_TOTAL = 12;
export const TEMPO_STEP = 4; // BPM up after 2 clean runs in a row, down after a miss
export const START_BPM = 60;

/** Concert keys round the circle of 4ths. */
export const CYCLE_4THS = ['C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'B', 'E', 'A', 'D', 'G'];

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pcOf = (name: string) => {
  const m = /^([A-G])(#|b)?$/.exec(name);
  return m ? (((PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)) % 12) + 12) % 12 : -1;
};
/** The cycle's spelling of any concert key ("F#" → "Gb"). */
export const cycleKey = (concert: string) => CYCLE_4THS.find(k => pcOf(k) === pcOf(concert)) ?? 'C';

/** Progress is stored per written key, spelled the readable major way (concert C → "A" on alto). */
export const storedKey = (concert: string) => writtenKeyName(cycleKey(concert)) ?? concert;

/** Whether a concept reads as minor (its formula has a b3 and no natural 3). */
export function isMinor(c: Concept | undefined): boolean {
  if (c?.type === 'progression') return /minor/.test(c.id);
  const steps = c?.formula?.split(/\s+/) ?? [];
  return steps.includes('b3') && !steps.includes('3');
}

export type PatternFeel = 'eighths' | 'quarters';

export function patternTarget(patternId: string): { bpm: number; feel: PatternFeel } {
  const p = getPattern(patternId);
  const feel: PatternFeel = p?.feel ?? 'eighths';
  return { bpm: p?.targetBpm ?? (feel === 'quarters' ? 120 : 100), feel };
}

// ─── Writing the pattern out ──────────────────────────────────────────────────

type N = { li: number; abs: number; symbol?: string }; // letter index, absolute written pitch

const LOWEST = 3 * 12 + 10; // Bb3, a saxophone's lowest written note
const HIGHEST = 6 * 12 + 5; // F6, the top of the normal range

const pos = (n: NotationNote): N => {
  const { absolute, letterIndex } = notePosition(n);
  return { li: letterIndex + 7 * Math.floor(absolute / 12), abs: absolute };
};
const up = (n: N, octaves = 1): N => ({ li: n.li + 7 * octaves, abs: n.abs + 12 * octaves });
/** The letter to spell a pitch on: `li` if that needs at most one sharp or flat, else `alt`. */
function spell(li: number, abs: number, alt: number): N {
  const natural = [0, 2, 4, 5, 7, 9, 11][((li % 7) + 7) % 7];
  let acc = (((abs - natural) % 12) + 12) % 12;
  if (acc > 6) acc -= 12;
  return { li: Math.abs(acc) <= 1 ? li : alt, abs };
}
/** A half step below: on the letter below where that reads cleanly (E → D#), else the same letter (A# → A). */
const halfBelow = (n: N): N => spell(n.li - 1, n.abs - 1, n.li);
/** A step above, on the next letter: a half step above a major 3rd or 7th (the scale's 4th and
 *  root), a whole step otherwise. `fromRoot`: semitones above the chord root. */
const stepAbove = (n: N, fromRoot = 0): N => {
  const half = [4, 11].includes(((fromRoot % 12) + 12) % 12);
  return spell(n.li + 1, n.abs + (half ? 1 : 2), n.li);
};

/** The concept's notes in one octave, written pitch, from a concert root. */
function tonesOf(formula: string, concertRoot: string, minor: boolean): N[] | null {
  // Spell to match the key the player is told ("G# minor", not Ab)
  const written = writtenKeyName(concertRoot, minor);
  const spelled = spellFormula(concertRoot, formula, written ? keyAccidentals(written, minor) : undefined);
  if (!spelled) return null;
  const notes = spelled.notes.map(pos);
  // Keep the octave out of a formula that already lists it (e.g. "1 ... 8")
  return notes.filter((n, i) => i === 0 || n.abs - notes[0].abs < 12);
}

/** Two octaves of a scale or chord, for patterns that run past the top. */
const twoOctaves = (tones: N[]) => [...tones, ...tones.map(t => up(t)), up(tones[0], 2)];

type Groups = N[][];

function scaleGroups(patternId: string, tones: N[]): Groups | null {
  const n = tones.length;
  const x = twoOctaves(tones);
  const top = x[n];
  const at = (i: number, offsets: number[]) => offsets.map(o => x[i + o]);
  const each = (offsets: number[]): Groups => [...Array.from({ length: n }, (_, i) => at(i, offsets)), [top]];
  switch (patternId) {
    case 'straight':
      return [x.slice(0, n + 1), x.slice(0, n).reverse()];
    case 'thirds':
      return each([0, 2]);
    case 'fourths':
      return each([0, 3]);
    case 'triads-on-degrees':
      return each([0, 2, 4]);
    case 'sevenths-on-degrees':
      return each([0, 2, 4, 6]);
    case 'digital-1235':
      // 1-2-3-5 of each degree (on a 5-note scale, the next four notes are already 1-2-3-5)
      return each(n === 5 ? [0, 1, 2, 3] : [0, 1, 2, 4]);
    case 'sequence':
      return each([0, 1, 2, 3]);
    default:
      return null;
  }
}

function chordGroups(patternId: string, tones: N[]): Groups | null {
  const m = tones.length;
  const x = twoOctaves(tones);
  switch (patternId) {
    case 'arpeggio':
      return [x.slice(0, m + 1), x.slice(0, m).reverse()];
    case 'arpeggio-inversions':
      return Array.from({ length: m }, (_, r) => x.slice(r, r + m + 1));
    case 'digital-1235':
      // 1-2-3-5 from the root, then from each chord tone up the chord
      return [[x[0], stepAbove(x[0]), x[1], x[2]], ...Array.from({ length: m - 1 }, (_, r) => x.slice(r + 1, r + 4))];
    case 'chromatic-approach':
      return x.slice(0, m + 1).map(t => [halfBelow(t), t]);
    case 'enclosure':
      return x.slice(0, m + 1).map(t => [stepAbove(t, t.abs - x[0].abs), halfBelow(t), t]);
    default:
      return null;
  }
}

function progressionGroups(patternId: string, concept: Concept, concertTonic: string, minor: boolean): Groups | null {
  const chords = concept.chords ?? [];
  const roots = progressionRoots(concertTonic, chords.map(c => c.numeral), minor);
  if (!roots || !chords.length) return null;
  const voiced = chords.map((c, i) => {
    const formula = getConcept(c.chord)?.formula ?? '1 3 5 b7';
    const concertRoot = concertNameFor(roots.roots[i]) ?? concertTonic;
    const spelled = spellFormula(concertRoot, formula, keyAccidentals(roots.writtenTonic, minor));
    const tones = spelled ? spelled.notes.map(pos) : [];
    return { symbol: `${roots.roots[i]}${CHORD_SYMBOL[c.chord] ?? ''}`, tones };
  });
  // Keep each chord near the last one (voice leading), so the line doesn't leap about
  let last = voiced[0]?.tones[0]?.abs ?? 60;
  const near = (t: N) => {
    let best = t;
    for (const k of [-1, 1]) {
      const cand = up(t, k);
      if (Math.abs(cand.abs - last) < Math.abs(best.abs - last) && cand.abs >= LOWEST) best = cand;
    }
    return best;
  };
  const groups: Groups = [];
  for (const { symbol, tones } of voiced) {
    if (!tones.length) continue;
    let g: N[];
    const third = tones[1] ?? tones[0];
    const seventh = tones[3] ?? tones[2] ?? tones[0];
    switch (patternId) {
      case 'chord-tones':
        g = tones.slice(0, 4);
        break;
      case 'guide-tones':
        g = [third, seventh].map(near);
        break;
      case 'chromatic-approach':
        g = [halfBelow(tones[0]), tones[0], tones[1] ?? tones[0], tones[2] ?? tones[0]];
        break;
      case 'enclosure':
        g = [stepAbove(third, third.abs - tones[0].abs), halfBelow(third), third, tones[2] ?? third];
        break;
      case 'sequence':
        g = [tones[0], stepAbove(tones[0]), tones[1] ?? tones[0], tones[2] ?? tones[0]];
        break;
      default:
        return null;
    }
    if (patternId !== 'guide-tones') {
      // Move the whole cell by octaves toward the previous chord
      const shift = Math.round((last - g[0].abs) / 12);
      if (shift) g = g.map(n => up(n, shift));
    }
    g[0] = { ...g[0], symbol };
    groups.push(g);
    last = g[g.length - 1].abs;
  }
  return groups;
}

const CHORD_SYMBOL: Record<string, string> = {
  maj7: 'maj7',
  dom7: '7',
  dom7b9: '7♭9',
  m6: 'm6',
  m7: 'm7',
  m7b5: 'm7♭5',
  dim7: '°7',
  'minor-triad': 'm',
  'major-triad': '',
  six: '6',
  mmaj7: 'm(maj7)',
  alt7: '7alt',
};

/** Shift into the horn's range; drop groups that still run past the top. */
function fitRange(groups: Groups): Groups {
  const all = groups.flat();
  if (!all.length) return groups;
  const lo = Math.min(...all.map(n => n.abs));
  const hi = Math.max(...all.map(n => n.abs));
  let shift = 0;
  if (lo < LOWEST) shift = Math.ceil((LOWEST - lo) / 12);
  else if (hi > HIGHEST && lo - 12 >= LOWEST) shift = -1;
  const shifted = shift ? groups.map(g => g.map(n => up(n, shift))) : groups;
  return shifted.filter(g => g.every(n => n.abs >= LOWEST && n.abs <= HIGHEST + 2));
}

export type PatternLine = {
  notation: NotationData;
  /** Concert MIDI note numbers, in order, for playback. */
  midi: number[];
  feel: PatternFeel;
  writtenKey: string; // the written key to show the player, e.g. "D"
};

/**
 * Today's pattern on a concept, in a concert key: the staff (the player's written pitch) and
 * the concert pitches to play back. Null when the concept/pattern pair has no written form.
 */
export function patternLine(conceptId: string, patternId: string, concertKey: string): PatternLine | null {
  const concept = getConcept(conceptId);
  const pattern = getPattern(patternId);
  if (!concept || !pattern) return null;
  const minor = isMinor(concept);
  const key = cycleKey(concertKey);
  let groups: Groups | null = null;
  if (concept.type === 'progression') groups = progressionGroups(pattern.id, concept, key, minor);
  else if (concept.formula) {
    const tones = tonesOf(concept.formula, key, minor);
    if (tones && tones.length >= 2) {
      groups = concept.type === 'scale' ? scaleGroups(pattern.id, tones) : concept.type === 'chord' ? chordGroups(pattern.id, tones) : null;
    }
  }
  if (!groups) return null;
  groups = fitRange(groups);
  const notes = groups.flat();
  if (!notes.length) return null;

  const { feel } = patternTarget(pattern.id);
  const perBar = concept.type === 'progression' ? groups[0].length : feel === 'eighths' ? 8 : 4;
  const staff: NotationNote[] = notes.map(n => {
    const note = noteAt(n.li, n.abs);
    return n.symbol ? { ...note, chordSymbol: n.symbol } : note;
  });
  // Lines of up to 16 notes (two bars of eighths), so the staff stays readable on a stand
  const lines: NotationLine[] = [];
  const perLine = concept.type === 'progression' ? perBar * 2 : 16;
  for (let i = 0; i < staff.length; i += perLine) lines.push({ notes: staff.slice(i, i + perLine), barEvery: perBar });

  const writtenKey = writtenKeyName(key, minor) ?? key;
  return {
    notation: {
      lines,
      concertLabel: `${concept.name}, ${pattern.name.toLowerCase()}, concert ${key}`,
      writtenLabel: `${concept.name} · ${pattern.name} · ${writtenKey}`,
    },
    midi: notes.map(n => soundingMidi(n.abs)),
    feel,
    writtenKey,
  };
}

// ─── Keys and pacing ──────────────────────────────────────────────────────────

export type PatternKeyRow = {
  itemId: string;
  pattern: string;
  writtenKey: string;
  bestBpm: number;
  reachedTarget: boolean;
  updatedAt: string; // ISO
};

/** The day a timestamp falls on, in local time or in `timeZone` (on the server: the user's). */
export const dayOf = (iso: string, timeZone?: string) => localDateKey(new Date(iso), timeZone);

const keyOrders = new Map<Instrument, string[]>();
/** The 12 concert keys, easiest → hardest to read and finger (library.json keyOrder, written pitch). */
export function keyOrder(): string[] {
  const known = keyOrders.get(player().instrument);
  if (known) return known;
  const written = library.keyOrder?.written ?? ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#'];
  const keys = written.map(w => cycleKey(concertNameFor(w) ?? 'C'));
  // Any key the data leaves out goes last, round the circle of 4ths
  const order = [...new Set([...keys, ...CYCLE_4THS])];
  keyOrders.set(player().instrument, order);
  return order;
}

export type KeyStatus = 'learned' | 'almost' | 'started' | 'new';

/** Where a key stands: learned (clean at target on 2 days), almost (clean once), started, or new. */
export function keyStatus(row: PatternKeyRow | undefined, targetBpm: number): KeyStatus {
  if (!row) return 'new';
  if (row.reachedTarget) return 'learned';
  if (row.bestBpm >= targetBpm) return 'almost';
  return row.bestBpm > 0 ? 'started' : 'new';
}

/**
 * A key's row after a clean run at `bpm`, or null when nothing changed. The two-day rule: the
 * first clean run at the target makes a key "almost"; another on a later day makes it learned.
 */
export function afterCleanRun(
  row: PatternKeyRow | undefined,
  run: Pick<PatternKeyRow, 'itemId' | 'pattern' | 'writtenKey'> & { bpm: number; targetBpm: number; now?: string }
): PatternKeyRow | null {
  const now = run.now ?? new Date().toISOString();
  const nowLearned = run.bpm >= run.targetBpm && !!row && keyStatus(row, run.targetBpm) === 'almost' && dayOf(row.updatedAt) < dayOf(now);
  if (run.bpm <= (row?.bestBpm ?? 0) && !nowLearned) return null;
  return {
    itemId: run.itemId,
    pattern: run.pattern,
    writtenKey: run.writtenKey,
    bestBpm: Math.max(run.bpm, row?.bestBpm ?? 0),
    reachedTarget: !!row?.reachedTarget || nowLearned,
    updatedAt: now,
  };
}

export type PatternSession = {
  order: string[]; // concert keys, easiest → hardest (after the tune's own, for a tune's item)
  recap: string | null; // a learned key due for a recap (most overdue), or null
  newKeys: string[]; // today's new keys (concert): unfinished ones first, then the next in order
  learned: string[]; // learned keys (clean at target on 2 days), concert
  almost: string[]; // clean at target once: one more day to go
  learnedToday: number;
  capped: boolean; // NEW_KEYS_PER_DAY already reached today
  done: boolean; // all 12 learned: the rung is learned
};

/**
 * The concert key an item starts in when it prepares a tune: the one its title names, else (guide
 * tones through the whole form) the tune's own key, when the item is in the same mode.
 */
export function tuneKeyOf(item: { topic: string; forTune?: string }, minor: boolean, tune?: { concertKey?: string | null }): string | undefined {
  if (!item.forTune || /^(skill|goal):/.test(item.forTune)) return undefined;
  const named = titleKey(item.topic);
  if (named) return cycleKey(named);
  const m = /^([A-G][#b]?) (major|minor)$/.exec(tune?.concertKey ?? '');
  return m && (m[2] === 'minor') === minor ? cycleKey(m[1]) : undefined;
}

/**
 * Today's plan for one item's pattern.
 * - `first`: the key the item starts in (a tune's own, see tuneKeyOf). It leads until it's learned;
 *   the other keys follow in the usual order.
 * - New keys: `perSession` of them (the goal's ramp, default 2): keys already started or
 *   almost learned come first, then untouched keys in difficulty order.
 * - Recap: the learned key most overdue for a recap. A key is due 1 day after it's learned,
 *   then 3, 7 and 21 days after each recap (`recaps`: concert key → days it was recapped).
 * - Order: today's keys start with the ones you skipped, then the longest unpracticed (`lastPlayed`:
 *   concert key → the day you last practiced it).
 */
export function patternSession(
  rows: PatternKeyRow[],
  opts: { pattern?: string; first?: string; perSession?: number; recaps?: Record<string, string[]>; lastPlayed?: Record<string, string>; today?: string; timeZone?: string } = {}
): PatternSession {
  const today = opts.today ?? localDateKey(new Date(), opts.timeZone);
  const pattern = opts.pattern ?? rows[0]?.pattern;
  const target = pattern ? patternTarget(pattern).bpm : 100;
  const order = opts.first ? [opts.first, ...keyOrder().filter(k => k !== opts.first)] : keyOrder();
  const byKey = new Map(rows.map(r => [r.writtenKey, r]));
  const status = (k: string) => keyStatus(byKey.get(storedKey(k)), target);
  const learned = order.filter(k => status(k) === 'learned');
  const almost = order.filter(k => status(k) === 'almost');
  const learnedToday = rows.filter(r => r.reachedTarget && dayOf(r.updatedAt, opts.timeZone) === today).length;
  const capped = learnedToday >= NEW_KEYS_PER_DAY;
  const rank: Record<KeyStatus, number> = { almost: 0, started: 1, new: 2, learned: 3 };
  const place = (k: string) => (k === opts.first ? -1 : rank[status(k)]);
  const left = order.filter(k => status(k) !== 'learned').sort((a, b) => place(a) - place(b));
  const per = Math.min(NEW_KEYS_MAX, Math.max(1, opts.perSession ?? NEW_KEYS_START));

  const newKeys = left.slice(0, Math.max(0, Math.min(per, NEW_KEYS_PER_DAY - learnedToday)));
  // Skipped last time (no day yet) goes first; the sort is stable, so equal keys keep their order
  const playedOn = (k: string) => opts.lastPlayed?.[k] ?? '';
  newKeys.sort((a, b) => playedOn(a).localeCompare(playedOn(b)));

  // Spaced recap: the most overdue learned key (none learned today: they were just played)
  let recap: string | null = null;
  let mostOverdue = -1;
  for (const k of learned) {
    const learnedOn = dayOf(byKey.get(storedKey(k))!.updatedAt, opts.timeZone);
    if (learnedOn >= today) continue;
    const done = (opts.recaps?.[k] ?? []).filter(d => d > learnedOn && d < today).sort();
    const last = done.at(-1) ?? learnedOn;
    const due = addDays(last, RECAP_INTERVALS[Math.min(done.length, RECAP_INTERVALS.length - 1)]);
    const overdue = daysBetween(due, today);
    if (overdue >= 0 && overdue > mostOverdue) {
      mostOverdue = overdue;
      recap = k;
    }
  }

  return {
    order,
    recap,
    newKeys,
    learned,
    almost,
    learnedToday,
    capped,
    done: learned.length >= KEYS_TOTAL,
  };
}

/**
 * The goal's next ramp after a session: `success` = every new key of the session was clean at
 * target and rated 3+. Two successes in a row add a key (up to NEW_KEYS_MAX); a miss takes one
 * away (down to NEW_KEYS_START).
 */
export function nextRamp(r: { newKeys: number; streak: number }, success: boolean): { newKeys: number; streak: number } {
  if (!success) return { newKeys: Math.max(NEW_KEYS_START, r.newKeys - 1), streak: 0 };
  if (r.streak + 1 >= 2) return { newKeys: Math.min(NEW_KEYS_MAX, r.newKeys + 1), streak: 0 };
  return { newKeys: r.newKeys, streak: r.streak + 1 };
}

/** Days each key was recapped, from session_log rows of recap cards ("routine:recap:<item id>"). */
export function recapDays(rows: { notion_id: string; key?: string | null; practiced_at: string }[], itemId: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const r of rows) {
    if (r.notion_id !== `routine:recap:${itemId}` || !r.key) continue;
    (out[cycleKey(r.key)] ??= []).push(r.practiced_at);
  }
  return out;
}

/**
 * A plan's text for the pattern coach, which shows today's keys live. The words were written when the
 * plan was made, so they repeat the keys at best and contradict them at worst: "… Today: new keys C, G.",
 * "… slow and even, in C". The comma before a key goes with it.
 */
export const withoutKeys = (text: string) =>
  text
    .replace(/\s*\bToday: (?=[^.]*\b[A-G][#b]?(?![a-z]))[^.]*\.?/g, '')
    .replace(/,? in (?:the key of )?[A-G][#b]?(?: (?:major|minor))?(?=[,.;:)]|$| (?:first|then|and|at|with|slowly)\b)/g, '')
    .trim();

/** What a drill is called on screen, in the key you're on: "Minor ii-V-i in E minor", "Dorian in B". */
export function drillTitle(conceptId: string, writtenKey: string): string {
  const c = getConcept(conceptId);
  if (!c) return writtenKey;
  // A chord's symbol in brackets repeats its name; a scale's brackets can tell two scales apart
  const name = c.type === 'chord' ? c.name.replace(/ \(.*\)$/, '') : c.name;
  return `${name} in ${writtenKey}${c.type === 'progression' && isMinor(c) ? ' minor' : ''}`;
}

/** What the item's own title adds to drillTitle: its tune, "Recap", "First look", or a name you gave it. */
export function drillContext(topic: string, conceptId: string): string | undefined {
  const built = /^(Recap|First look): /.exec(topic);
  if (built) return built[1];
  const tune = tuneOfTitle(topic);
  if (tune) return tune;
  const name = getConcept(conceptId)?.name.replace(/ \(.*\)$/, '').toLowerCase();
  return name && topic.toLowerCase().includes(name) ? undefined : shownTitle(topic);
}

/** Written names for concert keys, e.g. on alto ["G", "C"] → ["E", "A"]. */
export const writtenNames = (keys: string[], minor = false) => keys.map(k => writtenKeyName(k, minor) ?? k);

/** "II–V–I · In 3rds · keys E, A, D" — the next work on a pattern item. */
export function patternNextText(conceptId: string | undefined, patternId: string, s: PatternSession): string {
  const pattern = getPattern(patternId)?.name ?? patternId;
  const concept = conceptId ? getConcept(conceptId) : undefined;
  const minor = isMinor(concept);
  if (s.done) return `${pattern} learned in all 12 keys`;
  const keys = writtenNames(s.newKeys.length ? s.newKeys : s.order.filter(k => !s.learned.includes(k)).slice(0, NEW_KEYS_START), minor);
  return `${pattern} · keys ${keys.join(', ')}`;
}

/** Where an item's keys start: the key it was last played in, else a key its topic names
 *  ("E aeolian – Autumn Leaves" → E), else C. */
export function startKeyOf(rows: { notion_id: string; key?: string | null }[], item: { id: string; topic: string }): string | undefined {
  return lastKeyOf(rows, item.id) ?? parseTechniqueItem(item.topic)?.concertRoot;
}

/** The concert key an item was last played in (session_log rows, newest first). */
export function lastKeyOf(rows: { notion_id: string; key?: string | null }[], itemId: string): string | undefined {
  return rows.find(r => r.notion_id === itemId && r.key && /^[A-G](#|b)?$/.test(r.key))?.key ?? undefined;
}

/** "Recap D · new keys E, A, D" in written keys (what the staff shows). */
export function todayKeysText(s: PatternSession, minor = false): string {
  const parts: string[] = [];
  if (s.recap) parts.push(`recap ${writtenNames([s.recap], minor)[0]}`);
  if (s.newKeys.length) parts.push(`new keys ${writtenNames(s.newKeys, minor).join(', ')}`);
  return parts.join(' · ');
}

/**
 * A foundation exercise related to a concept, for the technique part of a skill-goal session:
 * a scale's first fitting chord as an arpeggio, a chord's fitting scale straight up and down,
 * a progression's last chord as an arpeggio. Null when there's none the coach can write out.
 */
export function relatedExercise(conceptId: string, concertKey = 'C'): { conceptId: string; pattern: string } | null {
  const c = getConcept(conceptId);
  if (!c) return null;
  const tries: { conceptId: string; pattern: string }[] = [];
  if (c.type === 'scale') for (const f of c.fits ?? []) tries.push({ conceptId: f, pattern: ladderFor('chord')[0] });
  if (c.type === 'progression' && c.chords?.length) tries.push({ conceptId: c.chords.at(-1)!.chord, pattern: ladderFor('chord')[0] });
  if (c.type === 'chord') {
    for (const r of c.related) tries.push({ conceptId: r.id, pattern: ladderFor(getConcept(r.id)?.type ?? 'scale')[0] });
  }
  return tries.find(t => patternLine(t.conceptId, t.pattern, concertKey)) ?? null;
}

/** What a code-built session tells the pattern coach: whose progress, the pattern and today's keys
 *  (`of`: this card's place among today's new-key cards, e.g. key 1 of 2). */
export type PatternCoachPlan = {
  itemId: string;
  conceptId: string;
  pattern: string;
  recap: string | null;
  newKeys: string[];
  of?: { index: number; total: number };
  bpm?: number; // the coach's starting tempo for today
};
