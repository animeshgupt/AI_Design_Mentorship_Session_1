// The daily quiz: short theory and ear cards, made in code from the library, your active goals
// and this week's practice. No model involved. Client-safe (no Supabase here).
//
// Every name is in WRITTEN pitch for Eb alto: the key you read, never the concert label.
// Sounds (Hear it) play at concert pitch, like "Hear it" in the pattern coach.
//
// A card is identified by its key, and the same key always makes the same card:
//   spell:<concept>:<written root>    which notes are in it
//   name:<concept>:<written root>     notes on the staff → which chord or scale
//   connect:prog:<concept>:<written key>   a ii-V-I's chords in a key
//   connect:fit:<scale>:<written root>     which chord a scale goes with
//   connect:bar:<tune>:<bar>               which scale fits a bar of a tune
//   hear:interval:<concept> · hear:quality:<chord> · hear:cadence:<progression>
//
// Spacing (Leitner): right moves a card up 1 → 3 → 7 → 21 → 60 days; wrong sends it back to 1.

import { getConcept } from './library';
import { concertNameFor, progressionRoots, spellFormula, type NotationNote } from './notation';
import { writtenChord } from './chords';
import { KEY_ORDER } from './patternCoach';

export type QuizKind = 'spell' | 'name' | 'connect' | 'hear';

export type QuizCard = {
  key: string;
  kind: QuizKind;
  topic: string; // short, for the summary and weak spots: "Spell G Dorian"
  prompt: string;
  options: string[];
  answer: number; // index into options
  explain: string; // shown after answering
  staff?: NotationNote[]; // written pitch
  audio?: number[][]; // concert MIDI, played one group after another (a group sounds together)
};

export const QUIZ_SIZE = 5;
export const NEW_PER_DAY = 2;
export const INTERVALS = [1, 3, 7, 21, 60];
export const WEAK_AFTER = 2; // missed this many times → a weak spot the weekly review mentions

// ─── Names ────────────────────────────────────────────────────────────────────

const CHORD_SUFFIX: Record<string, string> = {
  'major-triad': '',
  'minor-triad': 'm',
  'diminished-triad': '°',
  'augmented-triad': '+',
  maj7: 'maj7',
  dom7: '7',
  m7: 'm7',
  m7b5: 'ø7',
  dim7: '°7',
  mmaj7: 'm(maj7)',
  six: '6',
  m6: 'm6',
  sus7: '7sus4',
  dom7b9: '7(b9)',
  alt7: '7alt',
  aug7: '+7',
};
// Look-alikes to choose between
const CHORD_CHOICES = ['maj7', 'dom7', 'm7', 'm7b5', 'six', 'm6', 'dim7', 'mmaj7'];
const SCALE_CHOICES = ['major', 'dorian', 'mixolydian', 'lydian', 'aeolian', 'phrygian', 'locrian', 'melodic-minor', 'harmonic-minor'];
const EAR_QUALITIES = ['maj7', 'dom7', 'm7', 'm7b5'];
const EAR_INTERVALS = ['interval-m3', 'interval-M3', 'interval-P4', 'interval-P5', 'interval-M6', 'interval-m7', 'interval-tritone', 'interval-M2'];
// A tune chord's quality (concert Harte) → the library chord and the scale that fits it
const HARTE_CHORD: Record<string, string> = { maj7: 'maj7', '7': 'dom7', min7: 'm7', hdim7: 'm7b5', maj6: 'six', '6': 'six', min6: 'm6', dim7: 'dim7' };
const CHORD_SCALE: Record<string, string> = { maj7: 'major', six: 'major', dom7: 'mixolydian', m7: 'dorian', m7b5: 'locrian' };

const label = (conceptId: string) => getConcept(conceptId)?.name ?? conceptId;
const chordSymbol = (writtenRoot: string, chordId: string) => `${writtenRoot}${CHORD_SUFFIX[chordId] ?? ''}`;

/** A concept's notes from a written root, spelled in written pitch. */
function spelled(conceptId: string, writtenRoot: string) {
  const c = getConcept(conceptId);
  const concert = concertNameFor(writtenRoot);
  if (!c?.formula || !concert) return null;
  // Keep the root as asked ("C", not "B#" for a diminished 7th)
  return spellFormula(concert, c.formula, /#/.test(writtenRoot) ? 'sharp' : 'flat');
}

// ─── Deterministic order ──────────────────────────────────────────────────────

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** The same key always shuffles the same way. Returns the options and where the answer went. */
function shuffled(key: string, correct: string, wrong: string[]): { options: string[]; answer: number } {
  const all = [correct, ...wrong.filter((w, i) => w !== correct && wrong.indexOf(w) === i).slice(0, 3)];
  let seed = hash(key);
  const rand = () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return seed / 2 ** 32;
  };
  const order = all.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { options: order.map(i => all[i]), answer: order.indexOf(0) };
}

/** One note a half step off with the same letter: F# → F or F##, Bb → B or Bbb. */
function nudge(name: string, dir: 1 | -1): string {
  const m = /^([A-G])(#*|b*)$/.exec(name);
  if (!m) return name;
  const acc = m[2].startsWith('#') ? m[2].length : -m[2].length;
  const next = acc + dir;
  if (Math.abs(next) > 1) return name; // no double sharps/flats as distractors
  return m[1] + (next > 0 ? '#' : next < 0 ? 'b' : '');
}
function nearMisses(names: string[]): string[] {
  const out: string[] = [];
  for (const dir of [1, -1] as const) {
    for (let i = names.length - 1; i >= 1; i--) {
      const n = nudge(names[i], dir);
      if (n !== names[i]) out.push(names.map((x, j) => (j === i ? n : x)).join(' '));
    }
  }
  return out;
}

// ─── Cards ────────────────────────────────────────────────────────────────────

export type TuneForQuiz = { id: string; title: string; chordChanges: string[] };

/** The card for a key, or null if it can't be made (unknown concept, tune not given…). */
export function buildCard(key: string, tunes: Record<string, TuneForQuiz> = {}): QuizCard | null {
  const [kind, a, b, c] = key.split(':');
  if (kind === 'spell') {
    const s = spelled(a, b);
    if (!s) return null;
    const what = `${s.writtenRoot} ${label(a)}`;
    const correct = s.names.join(' ');
    return {
      key,
      kind,
      topic: `Spell ${what}`,
      prompt: `Which notes are in ${what}? (written for alto)`,
      ...shuffled(key, correct, nearMisses(s.names)),
      explain: `${what}: ${correct}`,
    };
  }
  if (kind === 'name') {
    const concept = getConcept(a);
    const s = spelled(a, b);
    if (!concept || !s) return null;
    const isChord = concept.type === 'chord';
    const name = (id: string) => (isChord ? chordSymbol(s.writtenRoot, id) : `${s.writtenRoot} ${label(id)}`);
    const pool = (isChord ? CHORD_CHOICES : SCALE_CHOICES).filter(id => id !== a && spelled(id, b)?.names.join() !== s.names.join());
    const wrong = [...pool.slice(hash(key) % pool.length), ...pool].map(name);
    return {
      key,
      kind,
      topic: `Name ${name(a)}`,
      prompt: isChord ? 'Which chord is this?' : 'Which scale is this?',
      ...shuffled(key, name(a), wrong),
      explain: `${name(a)}: ${s.names.join(' ')}`,
      staff: s.notes,
    };
  }
  if (kind === 'connect' && a === 'prog') {
    const concept = getConcept(b);
    const concert = concertNameFor(c);
    if (!concept?.chords?.length || !concert) return null;
    const minor = /minor/.test(b);
    const roots = progressionRoots(concert, concept.chords.map(x => x.numeral), minor);
    if (!roots || roots.roots.includes('?')) return null;
    const ids = concept.chords.map(x => x.chord);
    const line = (qualities: string[], rs = roots.roots) => rs.map((r, i) => chordSymbol(r, qualities[i])).join(' · ');
    const correct = line(ids);
    const swap = (i: number, id: string) => ids.map((q, j) => (j === i ? id : q));
    const wrong = [line(swap(0, ids[0] === 'm7' ? 'dom7' : 'm7')), line(swap(1, 'maj7')), line(swap(2, ids[2] === 'maj7' ? 'dom7' : 'maj7')), line(swap(0, 'maj7'))];
    return {
      key,
      kind,
      topic: `${concept.name} in ${roots.writtenTonic}`,
      prompt: `${concept.name} in ${roots.writtenTonic}${minor ? ' minor' : ''} (written): which chords?`,
      ...shuffled(key, correct, wrong),
      explain: `${concept.name} in ${roots.writtenTonic}: ${correct}`,
    };
  }
  if (kind === 'connect' && a === 'fit') {
    const scale = getConcept(b);
    const s = spelled(b, c);
    const fit = scale?.fits?.[0];
    if (!scale || !s || !fit) return null;
    const correct = chordSymbol(s.writtenRoot, fit);
    const wrong = CHORD_CHOICES.filter(id => !scale.fits!.includes(id)).map(id => chordSymbol(s.writtenRoot, id));
    const what = `${s.writtenRoot} ${scale.name}`;
    return {
      key,
      kind,
      topic: `What ${what} fits`,
      prompt: `Which chord does ${what} go with?`,
      ...shuffled(key, correct, [...wrong.slice(hash(key) % wrong.length), ...wrong]),
      explain: `${what} fits ${correct}.`,
    };
  }
  if (kind === 'connect' && a === 'bar') {
    const tune = tunes[b];
    const bar = Number(c);
    const harte = tune?.chordChanges[bar - 1]?.split(/\s+/).find(t => t && t !== '%');
    const chordId = harte ? HARTE_CHORD[/^[A-G][#b]?:?([a-z0-9]*)/.exec(harte)?.[1] || 'maj'] : undefined;
    const scaleId = chordId ? CHORD_SCALE[chordId] : undefined;
    const w = harte ? writtenChord(harte) : null;
    if (!tune || !w || !scaleId) return null;
    const root = w.tones[0];
    const name = (id: string) => `${root} ${label(id)}`;
    const wrong = ['dorian', 'mixolydian', 'major', 'locrian', 'lydian'].filter(id => id !== scaleId).map(name);
    return {
      key,
      kind,
      topic: `Bar ${bar} of ${tune.title}`,
      prompt: `Bar ${bar} of ${tune.title} is ${w.symbol} (written). Which scale fits it?`,
      ...shuffled(key, name(scaleId), wrong),
      explain: `${w.symbol} → ${name(scaleId)}`,
    };
  }
  if (kind === 'hear') {
    const root = 55 + (hash(key) % 8); // concert G3–D4: a comfortable middle register
    if (a === 'interval') {
      const concept = getConcept(b);
      if (!concept?.semitones) return null;
      const others = EAR_INTERVALS.filter(id => id !== b).map(label);
      return {
        key,
        kind,
        topic: `Hear a ${concept.name.toLowerCase()}`,
        prompt: 'Which interval do you hear?',
        ...shuffled(key, concept.name, [...others.slice(hash(key) % others.length), ...others]),
        explain: `${concept.name}: ${concept.semitones} half steps.`,
        audio: [[root], [root + concept.semitones]],
      };
    }
    if (a === 'quality') {
      const s = spelled(b, 'C');
      if (!s) return null;
      const others = EAR_QUALITIES.filter(id => id !== b).map(label);
      return {
        key,
        kind,
        topic: `Hear a ${label(b)} chord`,
        prompt: 'Which chord quality do you hear?',
        ...shuffled(key, label(b), others),
        explain: `${label(b)}.`,
        audio: [s.semitones.map(x => root + x)],
      };
    }
    if (a === 'cadence') {
      const concept = getConcept(b);
      if (!concept?.chords?.length) return null;
      const minor = /minor/.test(b);
      // Voiced in the key of the root: ii, V, i/I as close-position seventh chords
      const degree: Record<string, number> = { ii: 2, V: 7, I: 0, i: 0 };
      const groups = concept.chords.map(x => {
        const tones = spelled(x.chord, 'C')?.semitones ?? [0];
        const r = root + (degree[x.numeral] ?? 0) - (degree[x.numeral] === 7 ? 12 : 0);
        return tones.map(t => r + t);
      });
      return {
        key,
        kind,
        topic: `Hear a ${minor ? 'minor' : 'major'} ii-V-I`,
        prompt: 'Major or minor ii-V-I?',
        ...shuffled(key, minor ? 'Minor ii-V-I' : 'Major ii-V-I', [minor ? 'Major ii-V-I' : 'Minor ii-V-I']),
        explain: minor ? 'Minor: ø7 → 7 → minor.' : 'Major: m7 → 7 → maj7.',
        audio: groups,
      };
    }
  }
  return null;
}

// ─── What to learn: new cards from this week's practice ───────────────────────

export type QuizGoal = { id: string; kind: 'skill' | 'tune'; status: string; conceptId: string | null; tuneId: string | null };

/**
 * New card keys tied to what you're working on: active goals only, the keys you practised this
 * week (or the first key on the ladder), the tune bars you worked on (or the first 8).
 * Mixed by kind so a day's new cards aren't all the same sort.
 */
export function candidateKeys(opts: {
  goals: QuizGoal[];
  keysThisWeek: Record<string, string[]>; // goal id → written keys practised in the last 7 days
  barsThisWeek: Record<string, number[]>; // tune id → bars worked on in the last 7 days
  tunes: Record<string, TuneForQuiz>;
}): string[] {
  const byKind: Record<QuizKind, string[]> = { spell: [], name: [], connect: [], hear: [] };
  const add = (k: string) => {
    const kind = k.split(':')[0] as QuizKind;
    if (!byKind[kind].includes(k) && buildCard(k, opts.tunes)) byKind[kind].push(k);
  };
  for (const g of opts.goals.filter(g => g.status === 'active')) {
    if (g.kind === 'skill' && g.conceptId) {
      const c = getConcept(g.conceptId);
      if (!c) continue;
      const keys = opts.keysThisWeek[g.id]?.length ? opts.keysThisWeek[g.id] : [KEY_ORDER[0]];
      for (const k of keys) {
        if (c.type === 'progression') {
          add(`connect:prog:${c.id}:${k}`);
          continue;
        }
        add(`spell:${c.id}:${k}`);
        add(`name:${c.id}:${k}`);
        if (c.type === 'scale' && c.fits?.length) add(`connect:fit:${c.id}:${k}`);
      }
      if (c.type === 'progression') add(`hear:cadence:${/minor/.test(c.id) ? 'ii-v-i-minor' : 'ii-v-i-major'}`);
      else if (c.type === 'chord' && EAR_QUALITIES.includes(c.id)) add(`hear:quality:${c.id}`);
      else if (c.type === 'scale' && c.fits?.[0] && EAR_QUALITIES.includes(c.fits[0])) add(`hear:quality:${c.fits[0]}`);
      else if (c.type === 'interval') add(`hear:interval:${c.id}`);
    }
    if (g.kind === 'tune' && g.tuneId && opts.tunes[g.tuneId]) {
      const bars = opts.barsThisWeek[g.tuneId]?.length ? opts.barsThisWeek[g.tuneId] : [1, 2, 3, 4, 5, 6, 7, 8];
      const seen = new Set<string>();
      for (const bar of bars) {
        const harte = opts.tunes[g.tuneId].chordChanges[bar - 1]?.split(/\s+/)[0] ?? '';
        if (seen.has(harte)) continue; // one card per chord, not per bar
        seen.add(harte);
        add(`connect:bar:${g.tuneId}:${bar}`);
        const q = HARTE_CHORD[/^[A-G][#b]?:?([a-z0-9]*)/.exec(harte)?.[1] || 'maj'];
        if (q && EAR_QUALITIES.includes(q)) add(`hear:quality:${q}`);
      }
    }
  }
  // Round-robin across kinds
  const out: string[] = [];
  const kinds: QuizKind[] = ['spell', 'connect', 'name', 'hear'];
  for (let i = 0; out.length < Object.values(byKind).flat().length; i++) {
    for (const k of kinds) if (byKind[k][i]) out.push(byKind[k][i]);
  }
  return out;
}

// ─── Spacing ──────────────────────────────────────────────────────────────────

export type QuizRow = {
  card_key: string;
  kind: string;
  due_on: string; // YYYY-MM-DD
  interval_days: number;
  ease: number;
  last_result: 'right' | 'wrong' | null;
  reps: number;
  lapses: number;
  introduced_on: string | null;
  last_seen_on: string | null;
};

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The card's state after an answer. Right: the next interval up. Wrong: back to 1 day. */
export function afterAnswer(row: QuizRow | null, cardKey: string, right: boolean, today: string): QuizRow {
  const prev = row?.interval_days ?? 0;
  const interval = right ? (INTERVALS.find(i => i > prev) ?? INTERVALS[INTERVALS.length - 1]) : INTERVALS[0];
  const ease = Math.round(Math.max(1.3, Math.min(3, (row?.ease ?? 2.5) + (right ? 0.1 : -0.2))) * 100) / 100;
  return {
    card_key: cardKey,
    kind: cardKey.split(':')[0],
    due_on: addDays(today, interval),
    interval_days: interval,
    ease,
    last_result: right ? 'right' : 'wrong',
    reps: (row?.reps ?? 0) + 1,
    lapses: (row?.lapses ?? 0) + (right ? 0 : 1),
    introduced_on: row?.introduced_on ?? today,
    last_seen_on: today,
  };
}

/**
 * Today's cards: what's due first (oldest first, most-missed first), then up to 2 new ones a day.
 * `round` 0 is the daily quiz (5 cards, fewer if some were answered already today); each
 * "One more round" adds up to 5 more and 2 more new ones.
 */
export function dailyMix(opts: { rows: QuizRow[]; candidates: string[]; today: string; round?: number }): string[] {
  const round = opts.round ?? 0;
  const answeredToday = opts.rows.filter(r => r.last_seen_on === opts.today).length;
  const size = round === 0 ? Math.max(0, QUIZ_SIZE - answeredToday) : QUIZ_SIZE;
  if (!size) return [];
  const due = opts.rows
    .filter(r => r.due_on <= opts.today && r.last_seen_on !== opts.today)
    .sort((a, b) => a.due_on.localeCompare(b.due_on) || b.lapses - a.lapses)
    .map(r => r.card_key);
  const known = new Set(opts.rows.map(r => r.card_key));
  const introducedToday = opts.rows.filter(r => r.introduced_on === opts.today).length;
  const newRoom = Math.max(0, NEW_PER_DAY * (round + 1) - introducedToday);
  const fresh = opts.candidates.filter(k => !known.has(k)).slice(0, newRoom);
  return [...due, ...fresh].slice(0, size);
}

/** Cards missed at least twice, most-missed first: the weekly review's weak spots. */
export function weakSpots(rows: QuizRow[], tunes: Record<string, TuneForQuiz> = {}): { key: string; topic: string; misses: number }[] {
  return rows
    .filter(r => r.lapses >= WEAK_AFTER)
    .sort((a, b) => b.lapses - a.lapses)
    .map(r => ({ key: r.card_key, topic: buildCard(r.card_key, tunes)?.topic ?? r.card_key, misses: r.lapses }));
}
