// The quiz: short multiple-choice cards in three sections, made in code from the library, your
// active goals and this week's practice. No model involved. Client-safe (no Supabase here).
//
// Every name is in WRITTEN pitch for Eb alto: the key you read, never the concert label.
// Sounds play at concert pitch, like "Hear it" in the pattern coach (written − a major 6th).
//
// A card is identified by its key, and the same key always makes the same card.
//   Notation:  note:<note><octave> · ivl:<root>:<interval>:<m|h> · name:<concept>:<root>
//              spell:<concept>:<root> · wrong:<concept>:<root>:<position> · keysig:<key>
//   Ear:       hear:interval:<interval> · hear:hinterval:<interval> · hear:quality:<chord>
//              hear:scale:<scale> · hear:melody:<scale>:<root>:<n>
//              hear:note:<written key>:<semitones above the tonic>  (the key's cadence, then one note)
//   Sequences: seqp:read|hear:<progression>:<key> · seqp:tune:<tune>:<chord index>
//              seqs:read|hear:<scale>:<pattern>:<root> · connect:prog|fit|bar:…
//
// Spacing (Leitner): right moves a card up 1 → 3 → 7 → 21 → 60 days; wrong sends it back to 1.

import { getConcept, library } from './library';
import { concertNameFor, keyAccidentals, noteAt, notePosition, progressionRoots, spellFormula, type NotationLine, type NotationNote } from './notation';
import { writtenChord } from './chords';
import { KEY_ORDER, patternLine } from './patternCoach';
import { nameOfPc, pcOfName } from './pitch';

export type QuizSection = 'notation' | 'ear' | 'sequences';
export const SECTIONS: { id: QuizSection; label: string; blurb: string }[] = [
  { id: 'notation', label: 'Notation', blurb: 'Read notes, intervals, chords, scales and key signatures on the staff' },
  { id: 'ear', label: 'Ear', blurb: 'Intervals, chord qualities, scales, and which melody you heard' },
  { id: 'sequences', label: 'Sequences', blurb: 'Which progression or scale sequence it is, read or heard' },
];

export type QuizCard = {
  key: string;
  kind: string; // the key's first part: note, ivl, name, hear, seqp…
  section: QuizSection;
  topic: string; // short, for the summary and weak spots: "Spell G Dorian"
  prompt: string;
  options: string[];
  answer: number; // index into options
  explain: string; // shown after answering
  staff?: NotationLine[]; // written pitch
  optionStaffs?: NotationLine[]; // one per option, when the choices are staffs (A–D)
  audio?: { groups: number[][]; step: number }; // concert MIDI; a group sounds together, `step` seconds apart
  optionPcs?: number[]; // written pitch class of each option, when you can answer by playing it on the horn
};

export const QUIZ_SIZE = 5;
export const NEW_PER_DAY = 2;
export const INTERVALS = [1, 3, 7, 21, 60];
export const WEAK_AFTER = 2; // missed this many times → a weak spot the weekly review mentions

/** Which section a card belongs to, from its key alone (so no extra column is needed). */
export function sectionOf(key: string): QuizSection {
  const [kind, a] = key.split(':');
  if (kind === 'seqp' || kind === 'seqs' || kind === 'connect' || (kind === 'hear' && a === 'cadence')) return 'sequences';
  if (kind === 'hear') return 'ear';
  return 'notation';
}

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
const EAR_QUALITIES = ['maj7', 'dom7', 'm7', 'm7b5', 'dim7'];
const EAR_SCALES = ['major', 'dorian', 'mixolydian', 'aeolian', 'lydian', 'phrygian', 'harmonic-minor', 'melodic-minor'];
const ALL_INTERVALS = library.concepts.filter(c => c.type === 'interval').map(c => c.id);
const SEQ_PROGRESSIONS = ['ii-v-i-major', 'ii-v-i-minor', 'i-vi-ii-v', 'iii-vi-ii-v', 'backdoor-ii-v', 'tritone-sub', 'jazz-blues', 'minor-blues'];
const SEQ_SCALES = ['major', 'dorian', 'mixolydian', 'aeolian', 'lydian', 'melodic-minor', 'harmonic-minor', 'blues'];
const SEQ_PATTERNS = library.patterns.filter(p => p.appliesTo.includes('scale')).map(p => p.id);
// Major keys by signature: sharps then flats, 0–6
const SHARP_KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#'];
const FLAT_KEYS = ['C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb'];
// A tune chord's quality (concert Harte) → the library chord and the scale that fits it
const HARTE_CHORD: Record<string, string> = { maj: 'major-triad', min: 'minor-triad', maj7: 'maj7', '7': 'dom7', min7: 'm7', hdim7: 'm7b5', maj6: 'six', '6': 'six', min6: 'm6', dim7: 'dim7', minmaj7: 'mmaj7' };
const CHORD_SCALE: Record<string, string> = { maj7: 'major', six: 'major', dom7: 'mixolydian', m7: 'dorian', m7b5: 'locrian' };

const label = (conceptId: string) => getConcept(conceptId)?.name ?? conceptId;
const chordSymbol = (writtenRoot: string, chordId: string) => `${writtenRoot}${CHORD_SUFFIX[chordId] ?? ''}`;
const line = (notes: NotationNote[], extra: Partial<NotationLine> = {}): NotationLine => ({ notes, ...extra });
/** Written note → concert MIDI (written absolute C4 = 48 → MIDI +12 → concert −9). */
const concertMidi = (n: NotationNote) => notePosition(n).absolute + 3;

/** A concept's notes from a written root, spelled in written pitch (root in octave 4). */
function spelled(conceptId: string, writtenRoot: string) {
  const c = getConcept(conceptId);
  const concert = concertNameFor(writtenRoot);
  if (!c?.formula || !concert) return null;
  // Keep the root as asked ("C", not "B#" for a diminished 7th)
  return spellFormula(concert, c.formula, /#/.test(writtenRoot) ? 'sharp' : 'flat');
}

// ─── Deterministic order ──────────────────────────────────────────────────────

export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function seeded(seed: string) {
  let x = hash(seed);
  return () => {
    x = (Math.imul(x ^ (x >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return x / 2 ** 32;
  };
}
export function shuffle<T>(items: T[], seed: string): T[] {
  const out = [...items];
  const rand = seeded(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
/** 4 options: the answer and the first 3 distinct near-misses, shuffled the same way every time. */
function choices(key: string, correct: string, wrong: string[]): { options: string[]; answer: number } | null {
  const picked = [correct];
  for (const w of wrong) if (w && !picked.includes(w) && picked.length < 4) picked.push(w);
  if (picked.length < 4) return null;
  const order = shuffle([0, 1, 2, 3], key);
  return { options: order.map(i => picked[i]), answer: order.indexOf(0) };
}
const rotate = <T>(items: T[], key: string) => (items.length ? [...items.slice(hash(key) % items.length), ...items.slice(0, hash(key) % items.length)] : items);

/** One note a half step off with the same letter: F# → F, Bb → B; no double sharps/flats. */
function nudge(name: string, dir: 1 | -1): string {
  const m = /^([A-G])(#*|b*)$/.exec(name);
  if (!m) return name;
  const acc = m[2].startsWith('#') ? m[2].length : -m[2].length;
  const next = acc + dir;
  if (Math.abs(next) > 1) return name;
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

// ─── Building blocks ──────────────────────────────────────────────────────────

const CHROMATIC = '1 b2 2 b3 3 4 #4 5 b6 6 b7 7';
const DEGREE = ['root', 'b2', '2nd', 'b3', '3rd', '4th', '#4', '5th', 'b6', '6th', 'b7', '7th'];
/** Notes the "name the note" cards use: the major scale first, then the blue notes. */
export const NOTE_DEGREES = [0, 2, 4, 5, 7, 9, 11, 3, 10];
export const NOTE_KEYS = ['C', 'F', 'G', 'Bb']; // written; the easy end of the alto's key ladder

/** The 12 notes from a written tonic, named by their role in the key (Bb7's 7th is Ab, not G#). */
export function chromaticFrom(writtenKey: string): string[] | null {
  const concert = concertNameFor(writtenKey);
  const keyPc = pcOfName(writtenKey);
  if (!concert || keyPc == null) return null;
  const s = spellFormula(concert, CHROMATIC, keyAccidentals(writtenKey));
  const sharps = keyAccidentals(writtenKey) === 'sharp';
  const plain = (i: number) => nameOfPc(keyPc + i, sharps);
  // Spelled another way (C# for Db): plain names. Plain too where the role would need B#, Fb or a double accidental
  if (!s || s.writtenRoot !== writtenKey) return Array.from({ length: 12 }, (_, i) => plain(i));
  return s.names.map((n, i) => (/^[A-G](#|b)?$/.test(n) && !['B#', 'E#', 'Cb', 'Fb'].includes(n) ? n : plain(i)));
}

/**
 * Name the note: a I–IV–V–I in the key, a breath, then one note. You name it in written pitch
 * (12 choices from the tonic up), or play it on the horn.
 */
function noteInKey(writtenKey: string, semis: number, key: string): Body | null {
  if (!Number.isInteger(semis) || semis < 0 || semis > 11) return null;
  const names = chromaticFrom(writtenKey);
  const keyPc = pcOfName(writtenKey);
  if (!names || keyPc == null) return null;
  // Concert tonic between G3 and F#4: comfortable to hear, the note can sit above it
  let t = 48 + ((keyPc + 3) % 12);
  if (t < 55) t += 12;
  const I = [t, t + 4, t + 7];
  const IV = [t, t + 5, t + 9];
  const V = [t - 1, t + 2, t + 7];
  // Usually above the tonic, sometimes just below it
  const below = semis >= 7 && hash(key) % 3 === 0;
  const note = t + semis - (below ? 12 : 0);
  const name = names[semis];
  return {
    topic: `Hear the ${DEGREE[semis]} in ${writtenKey}`,
    prompt: `Key of ${writtenKey}. Which note comes after the chords?`,
    options: names,
    answer: semis,
    optionPcs: names.map(n => pcOfName(n) ?? -1),
    explain: `It was ${name}, the ${DEGREE[semis]} of ${writtenKey} major (written for alto).`,
    audio: { groups: [I, IV, V, I, [], [note]], step: 0.7 },
  };
}

/** Name-the-note cards for the drill: the major scale, then b3 and b7, in the easier keys. */
export function noteDrillKeys(): string[] {
  const out: string[] = [];
  for (const k of NOTE_KEYS) for (const s of NOTE_DEGREES) out.push(`hear:note:${k}:${s}`);
  return out.filter(k => buildCard(k));
}

/** A progression in a written key: chord symbols and stacked voicings (written), or null. */
function progressionIn(progId: string, writtenKey: string) {
  const concept = getConcept(progId);
  const concert = plainConcert(writtenKey);
  if (!concept?.chords?.length || !concert) return null;
  const minor = /minor/.test(progId);
  const roots = progressionRoots(concert, concept.chords.map(x => x.numeral), minor);
  if (!roots || roots.roots.includes('?')) return null;
  const chords = concept.chords.map((x, i) => {
    const s = spelled(x.chord, roots.roots[i]);
    return s ? { symbol: chordSymbol(roots.roots[i], x.chord), notes: s.notes } : null;
  });
  if (chords.some(c => !c)) return null;
  return { concept, tonic: roots.writtenTonic, minor, chords: chords as { symbol: string; notes: NotationNote[] }[] };
}

// Written Gb is concert Bbb: progressions only need the pitch, so name it plainly (A)
const PLAIN = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
function plainConcert(written: string): string | null {
  const c = concertNameFor(written);
  const m = c && /^([A-G])(#{1,2}|b{1,2})?$/.exec(c);
  if (!m) return null;
  const acc = !m[2] ? 0 : m[2][0] === '#' ? m[2].length : -m[2].length;
  return PLAIN[(PC[m[1]] + acc + 12) % 12];
}

/** Other progressions to choose from: the same length first. */
function otherProgressions(progId: string, key: string): string[] {
  const n = getConcept(progId)?.chords?.length ?? 0;
  const others = SEQ_PROGRESSIONS.filter(p => p !== progId);
  const near = rotate(others.filter(p => getConcept(p)?.chords?.length === n), key);
  const far = rotate(others.filter(p => getConcept(p)?.chords?.length !== n), key);
  return [...near, ...far].map(label);
}

/** A scale sequence from a written root: the staff (first 16 notes) and its concert pitches. */
function scaleSequence(scaleId: string, patternId: string, writtenRoot: string) {
  const concert = plainConcert(writtenRoot);
  const pl = concert ? patternLine(scaleId, patternId, concert) : null;
  if (!pl) return null;
  const notes = pl.notation.lines.flatMap(l => l.notes).slice(0, 16);
  return { notes, writtenKey: pl.writtenKey, midi: pl.midi.slice(0, 16) };
}
const seqLabel = (root: string, scaleId: string, patternId: string) => `${root} ${label(scaleId)} · ${(library.patterns.find(p => p.id === patternId)?.name ?? patternId).toLowerCase()}`;

/** ii-V-Is (major or minor) inside a tune's changes, as chord positions. */
export function tuneCadences(tune: TuneForQuiz): { index: number; bar: number; prog: 'ii-v-i-major' | 'ii-v-i-minor' }[] {
  const chords = tuneChords(tune);
  const out: { index: number; bar: number; prog: 'ii-v-i-major' | 'ii-v-i-minor' }[] = [];
  for (let i = 0; i + 2 < chords.length; i++) {
    const [a, b, c] = chords.slice(i, i + 3);
    const fourthUp = (x: number, y: number) => (y - x + 12) % 12 === 5;
    if (!fourthUp(a.pc, b.pc) || !fourthUp(b.pc, c.pc) || b.q !== 'dom7') continue;
    if (a.q === 'm7' && (c.q === 'maj7' || c.q === 'six' || c.q === 'major-triad')) out.push({ index: i, bar: a.bar, prog: 'ii-v-i-major' });
    if (a.q === 'm7b5' && (c.q === 'm7' || c.q === 'm6' || c.q === 'minor-triad' || c.q === 'mmaj7')) out.push({ index: i, bar: a.bar, prog: 'ii-v-i-minor' });
  }
  return out;
}
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function tuneChords(tune: TuneForQuiz) {
  const out: { bar: number; harte: string; q: string; pc: number }[] = [];
  tune.chordChanges.forEach((bar, i) => {
    for (const t of bar.split(/\s+/)) {
      const m = /^([A-G])([#b]?)(?::([a-z0-9]+))?/.exec(t);
      if (!m) continue;
      const q = HARTE_CHORD[m[3] ?? 'maj'] ?? '?';
      out.push({ bar: i + 1, harte: t, q, pc: (PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12) % 12 });
    }
  });
  return out;
}

// ─── Cards ────────────────────────────────────────────────────────────────────

export type TuneForQuiz = { id: string; title: string; chordChanges: string[] };

/** The card for a key, or null if it can't be made (unknown concept, tune not given…). */
export function buildCard(key: string, tunes: Record<string, TuneForQuiz> = {}): QuizCard | null {
  const body = buildBody(key, tunes);
  if (!body) return null;
  return { key, kind: key.split(':')[0], section: sectionOf(key), ...body };
}

type Body = Omit<QuizCard, 'key' | 'kind' | 'section'>;
function buildBody(key: string, tunes: Record<string, TuneForQuiz>): Body | null {
  const [kind, a, b, c, d] = key.split(':');

  // ── Notation ──
  if (kind === 'note') {
    const m = /^([A-G])(#|b)?([3-6])$/.exec(a ?? '');
    if (!m) return null;
    const li = 'CDEFGAB'.indexOf(m[1]);
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    const note = noteAt(li, Number(m[3]) * 12 + PC[m[1]] + acc);
    const name = m[1] + (m[2] ?? '');
    const letter = (o: number) => 'CDEFGAB'[(li + o + 7) % 7];
    const ok = (n: string) => !['E#', 'B#', 'Fb', 'Cb'].includes(n);
    const wrong = [m[2] ? m[1] : m[1] + (hash(key) % 2 ? '#' : 'b'), letter(1) + (m[2] ?? ''), letter(-1) + (m[2] ?? ''), letter(2), letter(-2)].filter(ok);
    const c4 = choices(key, name, wrong);
    return c4 && { topic: `Read ${name}`, prompt: 'Which note is this? (written for alto)', ...c4, explain: `That's ${name}.`, staff: [line([note])], optionPcs: c4.options.map(o => pcOfName(o) ?? -1) };
  }
  if (kind === 'ivl') {
    const concept = getConcept(b);
    const s = spelled(b, a);
    if (!concept?.semitones || !s || s.notes.length < 2) return null;
    const near = ALL_INTERVALS.filter(id => id !== b).sort((x, y) => Math.abs((getConcept(x)!.semitones ?? 0) - concept.semitones!) - Math.abs((getConcept(y)!.semitones ?? 0) - concept.semitones!));
    const c4 = choices(key, concept.name, near.map(label));
    const harmonic = c === 'h';
    return c4 && {
      topic: `Read a ${concept.name.toLowerCase()}`,
      prompt: `Which interval is this?${harmonic ? '' : ' (low note first)'}`,
      ...c4,
      explain: `${s.names.join(' to ')}: ${concept.name.toLowerCase()}, ${concept.semitones} half steps.`,
      staff: [line(s.notes, { stacked: harmonic })],
    };
  }
  if (kind === 'keysig') {
    const sharp = SHARP_KEYS.indexOf(a);
    const flat = FLAT_KEYS.indexOf(a);
    if (sharp < 0 && flat < 0) return null;
    const n = Math.max(sharp, flat);
    const same = sharp >= 0 ? SHARP_KEYS : FLAT_KEYS;
    const other = sharp >= 0 ? FLAT_KEYS : SHARP_KEYS;
    const count = n === 0 ? 'no sharps or flats' : `${n} ${sharp >= 0 ? 'sharp' : 'flat'}${n > 1 ? 's' : ''}`;
    const c4 = choices(key, `${a} major`, [same[n + 1], same[n - 1], other[n], other[n + 1], same[n + 2], same[n - 2], other[n - 1]].filter(Boolean).map(k => `${k} major`));
    return c4 && { topic: `Key signature of ${a} major`, prompt: 'Which major key has this key signature?', ...c4, explain: `${a} major: ${count}.`, staff: [line([], { keySignature: a })] };
  }
  if (kind === 'spell') {
    const s = spelled(a, b);
    if (!s) return null;
    const what = `${s.writtenRoot} ${label(a)}`;
    const correct = s.names.join(' ');
    const c4 = choices(key, correct, rotate(nearMisses(s.names), key));
    return c4 && { topic: `Spell ${what}`, prompt: `Which notes are in ${what}? (written for alto)`, ...c4, explain: `${what}: ${correct}` };
  }
  if (kind === 'name') {
    const concept = getConcept(a);
    const s = spelled(a, b);
    if (!concept || !s) return null;
    const isChord = concept.type === 'chord';
    const name = (id: string) => (isChord ? chordSymbol(s.writtenRoot, id) : `${s.writtenRoot} ${label(id)}`);
    const pool = (isChord ? CHORD_CHOICES : SCALE_CHOICES).filter(id => id !== a && spelled(id, b)?.names.join() !== s.names.join());
    const c4 = choices(key, name(a), rotate(pool, key).map(name));
    return c4 && {
      topic: `Name ${name(a)}`,
      prompt: isChord ? 'Which chord is this?' : 'Which scale is this?',
      ...c4,
      explain: `${name(a)}: ${s.names.join(' ')}`,
      staff: [line(s.notes, { stacked: isChord })],
    };
  }
  if (kind === 'wrong') {
    const concept = getConcept(a);
    const s = spelled(a, b);
    const pos = Number(c);
    if (!concept || !s || !(pos >= 1 && pos < s.notes.length)) return null;
    const { absolute, letterIndex } = notePosition(s.notes[pos]);
    // A half step off, same letter (so it reads as a wrong accidental, not a wrong letter)
    const tries = (hash(key) % 2 ? [1, -1] : [-1, 1]).map(dir => noteAt(letterIndex, absolute + dir));
    const shifted = tries.find(n => Math.abs(n.accidental) <= 1);
    if (!shifted) return null;
    const notes = s.notes.map((n, i) => (i === pos ? shifted : n));
    const others = s.notes.map((_, i) => i).filter(i => i !== pos);
    const c4 = choices(key, `Note ${pos + 1}`, rotate(others, key).map(i => `Note ${i + 1}`));
    const what = concept.type === 'chord' ? chordSymbol(s.writtenRoot, a) : `${s.writtenRoot} ${label(a)}`;
    return c4 && {
      topic: `Find the wrong note in ${what}`,
      prompt: `This should be ${what}${concept.type === 'chord' ? ' (arpeggio)' : ''}. Which note is wrong?`,
      ...c4,
      explain: `Note ${pos + 1} should be ${s.names[pos]}.`,
      staff: [line(notes)],
    };
  }

  // ── Ear ──
  if (kind === 'hear') {
    const root = 55 + (hash(key) % 8); // concert G3–D4: a comfortable middle register
    if (a === 'interval' || a === 'hinterval') {
      const concept = getConcept(b);
      if (!concept?.semitones) return null;
      const near = ALL_INTERVALS.filter(id => id !== b).sort((x, y) => Math.abs((getConcept(x)!.semitones ?? 0) - concept.semitones!) - Math.abs((getConcept(y)!.semitones ?? 0) - concept.semitones!));
      const c4 = choices(key, concept.name, near.map(label));
      const harmonic = a === 'hinterval';
      return c4 && {
        topic: `Hear a ${concept.name.toLowerCase()}${harmonic ? ' (together)' : ''}`,
        prompt: `Which interval do you hear${harmonic ? ', played together' : ''}?`,
        ...c4,
        explain: `${concept.name}: ${concept.semitones} half steps.`,
        audio: harmonic ? { groups: [[root, root + concept.semitones]], step: 1.6 } : { groups: [[root], [root + concept.semitones]], step: 0.9 },
      };
    }
    if (a === 'quality') {
      const s = spelled(b, 'C');
      if (!s || !EAR_QUALITIES.includes(b)) return null;
      const c4 = choices(key, label(b), rotate(EAR_QUALITIES.filter(id => id !== b), key).map(label));
      return c4 && { topic: `Hear a ${label(b)} chord`, prompt: 'Which chord quality do you hear?', ...c4, explain: `${label(b)}.`, audio: { groups: [s.semitones.map(x => root + x)], step: 1.6 } };
    }
    if (a === 'scale') {
      const s = spelled(b, 'C');
      if (!s || !EAR_SCALES.includes(b)) return null;
      const c4 = choices(key, label(b), rotate(EAR_SCALES.filter(id => id !== b), key).map(label));
      return c4 && {
        topic: `Hear ${label(b)}`,
        prompt: 'Which scale do you hear? (up from the root)',
        ...c4,
        explain: `${label(b)}: ${getConcept(b)?.formula ?? ''}`,
        audio: { groups: [...s.semitones, 12].map(x => [root + x]), step: 0.38 },
      };
    }
    if (a === 'melody') {
      const s = spelled(b, c);
      if (!s || s.notes.length < 5) return null;
      const scaleNote = (deg: number) => {
        const n = s.notes[deg % s.notes.length];
        const { absolute, letterIndex } = notePosition(n);
        return deg >= s.notes.length ? noteAt(letterIndex, absolute + 12) : n;
      };
      const shapes = [[0, 1, 2, 4], [0, 2, 1, 3], [0, 1, 3, 2], [2, 1, 0, 4], [0, 2, 4, 2], [4, 3, 2, 0], [0, 4, 2, 1], [1, 2, 3, 0], [4, 2, 3, 1], [0, 3, 2, 4]];
      const four = rotate(shapes, key).slice(0, 4);
      const right = Number(d) % 4 || 0;
      const melodies = four.map(sh => sh.map(scaleNote));
      const letters = ['A', 'B', 'C', 'D'];
      return {
        topic: `Hear a melody in ${s.writtenRoot} ${label(b)}`,
        prompt: 'Which of these is the melody you hear? (written for alto)',
        options: letters,
        answer: right,
        explain: `It was ${letters[right]}: ${four[right].map(x => x + 1).join('-')} of ${s.writtenRoot} ${label(b)}.`,
        optionStaffs: melodies.map(m => line(m)),
        audio: { groups: melodies[right].map(n => [concertMidi(n)]), step: 0.55 },
      };
    }
    if (a === 'note') return noteInKey(b, Number(c), key);
    if (a === 'cadence') return buildBody(`seqp:hear:${b}:C`, tunes); // older key for the same question
  }

  // ── Sequences ──
  if (kind === 'seqp' && (a === 'read' || a === 'hear')) {
    const p = progressionIn(b, c);
    if (!p || !SEQ_PROGRESSIONS.includes(b)) return null;
    const c4 = choices(key, p.concept.name, otherProgressions(b, key));
    if (!c4) return null;
    const explain = `${p.concept.name} in ${p.tonic}${p.minor ? ' minor' : ''}: ${p.chords.map(x => x.symbol).join(' · ')}`;
    if (a === 'read') {
      // Voicings on the staff, four bars a line; no chord symbols (that would give it away)
      const lines: NotationLine[] = [];
      for (let i = 0; i < p.chords.length; i += 4) lines.push({ notes: [], chords: p.chords.slice(i, i + 4).map(x => x.notes) });
      return { topic: `Read ${p.concept.name}`, prompt: 'Which progression is this? (written voicings)', ...c4, explain, staff: lines };
    }
    // Heard: each chord with its root an octave below
    const groups = p.chords.map(x => {
      const midi = x.notes.map(concertMidi);
      return [midi[0] - 12, ...midi];
    });
    return { topic: `Hear ${p.concept.name}`, prompt: 'Which progression do you hear?', ...c4, explain, audio: { groups, step: groups.length > 6 ? 0.9 : 1.3 } };
  }
  if (kind === 'seqp' && a === 'tune') {
    const tune = tunes[b];
    const found = tune && tuneCadences(tune).find(x => x.index === Number(c));
    if (!tune || !found) return null;
    const chords = tuneChords(tune).slice(found.index, found.index + 3);
    const symbols = chords.map(x => writtenChord(x.harte)?.symbol ?? x.harte);
    const c4 = choices(key, label(found.prog), [found.prog === 'ii-v-i-major' ? 'ii-v-i-minor' : 'ii-v-i-major', 'backdoor-ii-v', 'tritone-sub', 'i-vi-ii-v'].map(label));
    const bars = chords[0].bar === chords[2].bar ? `Bar ${chords[0].bar}` : `Bars ${chords[0].bar}–${chords[2].bar}`;
    return c4 && {
      topic: `${bars} of ${tune.title}`,
      prompt: `${bars} of ${tune.title}: ${symbols.join(' · ')} (written). Which progression is this?`,
      ...c4,
      explain: `${symbols.join(' · ')} is a ${label(found.prog).toLowerCase()}.`,
    };
  }
  if (kind === 'seqs' && (a === 'read' || a === 'hear')) {
    if (!SEQ_SCALES.includes(b) || !SEQ_PATTERNS.includes(c)) return null;
    const seq = scaleSequence(b, c, d);
    if (!seq) return null;
    const correct = seqLabel(seq.writtenKey, b, c);
    const otherScales = rotate(SEQ_SCALES.filter(x => x !== b && scaleSequence(x, c, d)), key);
    const otherPatterns = rotate(SEQ_PATTERNS.filter(x => x !== c && scaleSequence(b, x, d)), key);
    const wrong = [seqLabel(seq.writtenKey, otherScales[0], c), seqLabel(seq.writtenKey, b, otherPatterns[0]), seqLabel(seq.writtenKey, otherScales[1] ?? otherScales[0], otherPatterns[1] ?? otherPatterns[0]), seqLabel(seq.writtenKey, otherScales[2] ?? otherScales[0], c)];
    const c4 = choices(key, correct, wrong);
    if (!c4) return null;
    const explain = `${correct}.`;
    if (a === 'read') return { topic: `Read ${correct}`, prompt: 'Which scale and pattern is this? (written)', ...c4, explain, staff: [line(seq.notes.slice(0, 8)), line(seq.notes.slice(8))].filter(l => l.notes.length) };
    return { topic: `Hear ${correct}`, prompt: `Which scale and pattern do you hear? It starts on ${seq.writtenKey} (written).`, ...c4, explain, audio: { groups: seq.midi.map(m => [m]), step: 0.24 } };
  }
  if (kind === 'connect' && a === 'prog') {
    const p = progressionIn(b, c);
    if (!p || p.chords.length > 4) return null;
    const ids = p.concept.chords!.map(x => x.chord);
    const roots = p.chords.map(x => x.symbol.replace(/(maj7|m7|7.*|ø7|°7|m6|6|m\(maj7\)|m|°|\+.*)$/, ''));
    const lineOf = (qualities: string[]) => roots.map((r, i) => chordSymbol(r, qualities[i])).join(' · ');
    const correct = lineOf(ids);
    const swap = (i: number, id: string) => ids.map((q, j) => (j === i ? id : q));
    const c4 = choices(key, correct, [lineOf(swap(0, ids[0] === 'm7' ? 'dom7' : 'm7')), lineOf(swap(1, 'maj7')), lineOf(swap(ids.length - 1, ids[ids.length - 1] === 'maj7' ? 'dom7' : 'maj7')), lineOf(swap(0, 'maj7'))]);
    return c4 && {
      topic: `${p.concept.name} in ${p.tonic}`,
      prompt: `${p.concept.name} in ${p.tonic}${p.minor ? ' minor' : ''} (written): which chords?`,
      ...c4,
      explain: `${p.concept.name} in ${p.tonic}: ${correct}`,
    };
  }
  if (kind === 'connect' && a === 'fit') {
    const scale = getConcept(b);
    const s = spelled(b, c);
    const fit = scale?.fits?.[0];
    if (!scale || !s || !fit) return null;
    const correct = chordSymbol(s.writtenRoot, fit);
    const c4 = choices(key, correct, rotate(CHORD_CHOICES.filter(id => !scale.fits!.includes(id)), key).map(id => chordSymbol(s.writtenRoot, id)));
    const what = `${s.writtenRoot} ${scale.name}`;
    return c4 && { topic: `What ${what} fits`, prompt: `Which chord does ${what} go with?`, ...c4, explain: `${what} fits ${correct}.` };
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
    const c4 = choices(key, name(scaleId), ['dorian', 'mixolydian', 'major', 'locrian', 'lydian'].filter(id => id !== scaleId).map(name));
    return c4 && { topic: `Bar ${bar} of ${tune.title}`, prompt: `Bar ${bar} of ${tune.title} is ${w.symbol} (written). Which scale fits it?`, ...c4, explain: `${w.symbol} → ${name(scaleId)}` };
  }
  return null;
}

// ─── What to learn: new cards from this week's practice ───────────────────────

export type QuizGoal = { id: string; kind: 'skill' | 'tune'; status: string; conceptId: string | null; tuneId: string | null };

type Week = {
  goals: QuizGoal[];
  keysThisWeek: Record<string, string[]>; // goal id → written keys practised in the last 7 days
  barsThisWeek: Record<string, number[]>; // tune id → bars worked on in the last 7 days
  patternsThisWeek?: Record<string, string[]>; // goal id → practice patterns used this week
  tunes: Record<string, TuneForQuiz>;
};

/** Card keys for one active goal, from this week's keys and bars. */
function goalKeys(g: QuizGoal, w: Week): string[] {
  const out: string[] = [];
  if (g.kind === 'skill' && g.conceptId) {
    const c = getConcept(g.conceptId);
    if (!c) return out;
    const keys = w.keysThisWeek[g.id]?.length ? w.keysThisWeek[g.id] : [KEY_ORDER[0]];
    const patterns = w.patternsThisWeek?.[g.id]?.filter(p => SEQ_PATTERNS.includes(p)) ?? [];
    for (const k of keys) {
      if (c.type === 'progression') {
        out.push(`connect:prog:${c.id}:${k}`, `seqp:read:${c.id}:${k}`, `seqp:hear:${c.id}:${k}`);
        continue;
      }
      if (c.type === 'interval') {
        out.push(`ivl:${k}:${c.id}:m`, `hear:interval:${c.id}`, `ivl:${k}:${c.id}:h`, `hear:hinterval:${c.id}`);
        continue;
      }
      out.push(`spell:${c.id}:${k}`, `name:${c.id}:${k}`, `wrong:${c.id}:${k}:${2 + (hash(k) % 3)}`);
      if (c.type === 'scale') {
        if (c.fits?.length) out.push(`connect:fit:${c.id}:${k}`);
        out.push(`hear:melody:${c.id}:${k}:${hash(k) % 4}`);
        for (const p of patterns.length ? patterns : ['straight']) out.push(`seqs:read:${c.id}:${p}:${k}`, `seqs:hear:${c.id}:${p}:${k}`);
      }
    }
    if (c.type === 'chord') out.push(`hear:quality:${c.id}`);
    if (c.type === 'scale') out.push(`hear:scale:${c.id}`);
  }
  if (g.kind === 'tune' && g.tuneId && w.tunes[g.tuneId]) {
    const tune = w.tunes[g.tuneId];
    const bars = w.barsThisWeek[g.tuneId]?.length ? w.barsThisWeek[g.tuneId] : [1, 2, 3, 4, 5, 6, 7, 8];
    const seen = new Set<string>();
    for (const bar of bars) {
      const harte = tune.chordChanges[bar - 1]?.split(/\s+/)[0] ?? '';
      if (seen.has(harte)) continue; // one card per chord, not per bar
      seen.add(harte);
      out.push(`connect:bar:${g.tuneId}:${bar}`);
      const q = HARTE_CHORD[/^[A-G][#b]?:?([a-z0-9]*)/.exec(harte)?.[1] || 'maj'];
      if (q && EAR_QUALITIES.includes(q)) out.push(`hear:quality:${q}`);
    }
    for (const cad of tuneCadences(tune).filter(x => bars.includes(x.bar))) out.push(`seqp:tune:${g.tuneId}:${cad.index}`);
  }
  return out;
}

/**
 * New card keys tied to what you're working on: active goals only, the keys you practised this
 * week (or the first key on the ladder), the tune bars you worked on (or the first 8).
 * Mixed across the three sections so a day's new cards aren't all the same sort.
 */
export function candidateKeys(w: Week): string[] {
  const bySection: Record<QuizSection, string[]> = { notation: [], ear: [], sequences: [] };
  for (const g of w.goals.filter(g => g.status === 'active')) {
    for (const k of goalKeys(g, w)) {
      const s = sectionOf(k);
      if (!bySection[s].includes(k) && buildCard(k, w.tunes)) bySection[s].push(k);
    }
  }
  return interleave(Object.values(bySection));
}

function interleave(lists: string[][]): string[] {
  const out: string[] = [];
  for (let i = 0; lists.some(l => l[i]); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

/** Cards for free practice: general theory and ear cards in a section, beyond your goals. */
export function generalKeys(section: QuizSection, keys: string[] = KEY_ORDER.slice(0, 6)): string[] {
  const out: string[] = [];
  if (section === 'notation') {
    for (const oct of [4, 5]) for (const l of 'CDEFGAB') out.push(`note:${l}${oct}`);
    out.push('note:F#4', 'note:Bb4', 'note:C#5', 'note:Eb5', 'note:G#4', 'note:Ab4', 'note:F#5', 'note:Bb3', 'note:A3', 'note:G5');
    for (const k of SHARP_KEYS.concat(FLAT_KEYS.slice(1))) out.push(`keysig:${k}`);
    for (const r of ['C', 'D', 'F', 'G', 'Bb']) for (const i of ALL_INTERVALS) out.push(`ivl:${r}:${i}:${hash(r + i) % 2 ? 'h' : 'm'}`);
    for (const k of keys) {
      for (const c of ['major', 'dorian', 'mixolydian', 'maj7', 'dom7', 'm7', 'm7b5']) out.push(`name:${c}:${k}`, `spell:${c}:${k}`);
      for (const c of ['major', 'dorian', 'mixolydian', 'maj7', 'dom7', 'm7']) out.push(`wrong:${c}:${k}:${2 + (hash(k + c) % 3)}`);
    }
  }
  if (section === 'ear') {
    for (const i of ALL_INTERVALS) out.push(`hear:interval:${i}`, `hear:hinterval:${i}`);
    for (const q of EAR_QUALITIES) out.push(`hear:quality:${q}`);
    for (const s of EAR_SCALES) out.push(`hear:scale:${s}`);
    for (const k of keys.slice(0, 3)) for (const s of ['major', 'dorian', 'mixolydian']) out.push(`hear:melody:${s}:${k}:${hash(s + k) % 4}`);
    for (const k of NOTE_KEYS.slice(0, 2)) for (const s of NOTE_DEGREES) out.push(`hear:note:${k}:${s}`);
  }
  if (section === 'sequences') {
    for (const k of keys) {
      for (const p of SEQ_PROGRESSIONS) out.push(`seqp:read:${p}:${k}`, `seqp:hear:${p}:${k}`);
      out.push(`connect:prog:ii-v-i-major:${k}`, `connect:prog:ii-v-i-minor:${k}`);
      for (const s of SEQ_SCALES) {
        const p = SEQ_PATTERNS[hash(s + k) % SEQ_PATTERNS.length];
        out.push(`seqs:read:${s}:${p}:${k}`, `seqs:hear:${s}:${p}:${k}`);
      }
    }
  }
  return out.filter(k => buildCard(k));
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
  last_seen_on: string | null; // last answered in the daily quiz (free practice leaves it)
};

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The day a card was last answered (daily or free practice): due date minus its interval. */
export const answeredOn = (r: QuizRow) => addDays(r.due_on, -r.interval_days);

/**
 * The card's state after an answer. Right: the next interval up. Wrong: back to 1 day.
 * Free practice moves the spacing the same way but doesn't count toward today's daily quiz.
 */
export function afterAnswer(row: QuizRow | null, cardKey: string, right: boolean, today: string, opts: { practice?: boolean } = {}): QuizRow {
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
    introduced_on: opts.practice ? (row?.introduced_on ?? null) : (row?.introduced_on ?? today),
    last_seen_on: opts.practice ? (row?.last_seen_on ?? null) : today,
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

/**
 * Free practice in one section (or all, mixed): due cards first, then your goals' cards, then
 * general ones, in a different order each round. Any number of rounds; not limited to new-a-day.
 */
export function practiceMix(opts: {
  rows: QuizRow[];
  candidates: string[];
  section: QuizSection | 'mixed';
  count: number;
  today: string;
  round?: number;
  general?: (s: QuizSection) => string[];
}): string[] {
  const sections: QuizSection[] = opts.section === 'mixed' ? ['notation', 'ear', 'sequences'] : [opts.section];
  const seed = `${opts.today}:${opts.section}:${opts.round ?? 0}`;
  const per = sections.map(s => {
    const due = opts.rows.filter(r => sectionOf(r.card_key) === s && r.due_on <= opts.today).sort((a, b) => a.due_on.localeCompare(b.due_on)).map(r => r.card_key);
    const goal = shuffle(opts.candidates.filter(k => sectionOf(k) === s), seed);
    const general = shuffle((opts.general ?? generalKeys)(s), seed);
    return [...new Set([...due, ...goal, ...general])];
  });
  return interleave(per).slice(0, opts.count);
}

export type SectionStats = { section: QuizSection; due: number; answered7: number; accuracy7: number | null };

/** Per section: cards due today, and how many you got right of those answered in the last 7 days. */
export function sectionStats(rows: QuizRow[], today: string): SectionStats[] {
  const weekAgo = addDays(today, -7);
  return SECTIONS.map(({ id }) => {
    const mine = rows.filter(r => sectionOf(r.card_key) === id);
    const recent = mine.filter(r => answeredOn(r) > weekAgo && r.last_result);
    const right = recent.filter(r => r.last_result === 'right').length;
    return { section: id, due: mine.filter(r => r.due_on <= today).length, answered7: recent.length, accuracy7: recent.length ? Math.round((right / recent.length) * 100) : null };
  });
}

export type Streak = { current: number; best: number; doneToday: boolean };

/**
 * Days in a row you finished today's set. The run can end today or yesterday: it isn't broken
 * until a whole day goes by without the set. Days are local dates (YYYY-MM-DD) from the app.
 */
export function streakOf(days: string[], today: string): Streak {
  const set = new Set(days);
  const doneToday = set.has(today);
  let current = 0;
  for (let d = doneToday ? today : addDays(today, -1); set.has(d); d = addDays(d, -1)) current++;
  let best = 0;
  let run = 0;
  let prev = '';
  for (const d of [...set].filter(d => d <= today).sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return { current, best, doneToday };
}

/** The cards you've missed most (at least once), most-missed first: the Quiz page's weak spots. */
export function missedMost(rows: QuizRow[], n = 3): QuizRow[] {
  return rows
    .filter(r => r.lapses > 0)
    .sort((a, b) => b.lapses - a.lapses || (a.last_result === 'wrong' ? -1 : 0) - (b.last_result === 'wrong' ? -1 : 0) || a.card_key.localeCompare(b.card_key))
    .slice(0, n);
}

/** Cards missed at least twice, most-missed first: the weekly review's weak spots. */
export function weakSpots(rows: QuizRow[], tunes: Record<string, TuneForQuiz> = {}): { key: string; topic: string; misses: number }[] {
  return rows
    .filter(r => r.lapses >= WEAK_AFTER)
    .sort((a, b) => b.lapses - a.lapses)
    .map(r => ({ key: r.card_key, topic: buildCard(r.card_key, tunes)?.topic ?? r.card_key, misses: r.lapses }));
}
