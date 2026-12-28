// Teacher's work: what your teacher assigned, as the coach understood it, and how it's spread
// over the sessions before the next lesson. Pure functions, client-safe (no server imports).
//
// You type the assignment the way you'd say it ("1 3 b5 6 b7 in all keys"). The coach turns it
// into a draft (normalizeDraft checks it), you confirm or fix it, and only then is it saved. It
// never becomes a Notion practice item: each session gets one card per key in Technique, logged
// to session_log as "routine:assignment:<id>:<concert key>", and progress is read back from there.

import { cleanOptions } from './answers';
import { concertNameFor, notePosition, spellFormula, storedTitle, writtenKeyName, type NotationData, type NotationNote } from './notation';
import { cycleKey, keyOrder } from './patternCoach';
import { player, soundingMidi } from './player';
import { routineId } from './routine';

/** The most teacher's work one session holds, so it never crowds out the goal. */
export const MAX_BLOCK_MINUTES = 15;
export const MAX_MINUTES_PER_KEY = 10;
/** Keys in one session, and how many of them you haven't played yet. */
export const KEYS_PER_SESSION = 4;
export const NEW_KEYS_PER_SESSION = 2;
export const MAX_STEPS = 4;

export type Split = 'spread' | 'all';
export type Shape = 'upDown' | 'asWritten';

/** What the coach understood, before you save it. Keys are concert names (the app's own). */
export type AssignmentDraft = {
  raw: string; // your words, kept as typed
  title: string; // short name for the cards, e.g. "1 3 b5 6 b7"
  understood: string; // one or two sentences: what it thinks you're asked to do
  formula: string | null; // degrees to write out in every key, e.g. "1 3 b5 6 b7"; null when it isn't notes
  shape: Shape; // how the staff shows it: the set up and back down, or the line exactly as written
  keys: string[]; // concert keys, in playing order; [] = not key-based (one card a session)
  split: Split; // spread the keys over the days until the lesson, or keep going round them
  minutesPerKey: number;
  howTo: string[]; // the small steps, in order, for each key
  due: string; // YYYY-MM-DD: the next lesson
  question: string | null; // what it wasn't sure about, for you to check
  questionOptions?: string[]; // likely answers, the reading it took first (only on the card, not saved)
};

export type Assignment = AssignmentDraft & {
  id: string;
  createdAt: string;
  status: 'active' | 'done';
};

// ─── Dates ────────────────────────────────────────────────────────────────────

const parseDay = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
};
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b) - parseDay(a)) / 86_400_000);

/** The next lesson after today (a lesson today counts as done: next week's); no lessons, a week from today. */
export function nextLesson(today: string, weekday = player().lessonDay): string {
  const now = parseDay(today);
  const ahead = weekday === null ? 7 : (weekday - new Date(now).getUTCDay() + 7) % 7 || 7;
  return dayKey(now + ahead * 86_400_000);
}

// ─── Keys ─────────────────────────────────────────────────────────────────────

/** A written key name ("Bb", "F#") → the app's concert key (as the pattern coach stores it). */
export function concertFromWritten(written: string): string | null {
  const c = concertNameFor(written.trim());
  return c ? cycleKey(c) : null;
}

/** How a key is named: written, the readable spelling used everywhere else (Ab, not G#). The
 *  staff may spell the notes from the other name to avoid double flats; the sound is the same. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function keyLabel(concertKey: string, _formula?: string | null): string {
  return writtenKeyName(concertKey) ?? concertKey;
}

/** All 12, easiest → hardest (the pattern coach's order). */
export const allKeys = keyOrder;

// ─── Checking the coach's draft ───────────────────────────────────────────────

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Degrees only ("1 3 b5 6 b7"), and only if every one of them can be written out. Accepts
 * "3b" for b3 and ♭/♯; a leading "-" is the degree an octave below the root ("-6").
 */
export function cleanFormula(v: unknown): string | null {
  const s = text(v, 80).replace(/♭/g, 'b').replace(/♯/g, '#').replace(/,/g, ' ');
  const tokens = s
    .split(/\s+/)
    .filter(Boolean)
    .map(t => t.replace(/^(-?)(\d+)(bb|b|##|#)$/, '$1$3$2')); // "3b" → "b3"
  if (!tokens.length || tokens.length > 24 || !tokens.every(t => /^-?(bb|b|##|#)?(1[0-5]|[1-9])$/.test(t))) return null;
  const formula = tokens.join(' ');
  return spellFormula('C', formula.replace(/(^|\s)-/g, '$1')) ? formula : null;
}

/**
 * The coach's answer, made safe to show and save: unknown keys dropped (a draft that names
 * keys but none survive is refused), minutes clamped, the block kept under MAX_BLOCK_MINUTES,
 * a due date that's real and not in the past. Throws with a plain reason when it's unusable.
 */
export function normalizeDraft(
  input: Record<string, unknown>,
  raw: string,
  today: string,
  opts: { concertKeys?: boolean } = {} // a saved draft's keys are already concert names
): AssignmentDraft {
  const title = text(input.title, 40);
  const understood = text(input.understood, 300);
  if (!title || !understood) throw new Error("The coach couldn't make sense of that. Try saying it another way.");
  const formula = cleanFormula(input.formula);

  let keys: string[] = [];
  if (input.allKeys === true) keys = [...allKeys()];
  else if (Array.isArray(input.keys)) {
    const named = input.keys.map(k =>
      typeof k !== 'string' ? null : opts.concertKeys ? (/^[A-G](b|#)?$/.test(k) && concertNameFor(writtenKeyName(k) ?? '') ? cycleKey(k) : null) : concertFromWritten(k)
    );
    keys = [...new Set(named.filter((k): k is string => !!k))];
    if (input.keys.length && !keys.length) throw new Error("The coach named keys the app doesn't know. Try again.");
  }

  const split: Split = input.split === 'all' && keys.length > 1 ? 'all' : 'spread';
  let minutesPerKey = Math.round(Number(input.minutesPerKey));
  if (!Number.isFinite(minutesPerKey) || minutesPerKey < 1) minutesPerKey = keys.length ? 3 : 8;
  minutesPerKey = Math.min(keys.length ? MAX_MINUTES_PER_KEY : MAX_BLOCK_MINUTES, minutesPerKey);
  // Every key every session: the whole set has to fit in one block
  if (split === 'all') minutesPerKey = Math.max(1, Math.min(minutesPerKey, Math.floor(MAX_BLOCK_MINUTES / keys.length)));

  const howTo = (Array.isArray(input.howTo) ? input.howTo : [])
    .map(s => text(s, 140))
    .filter(Boolean)
    .slice(0, MAX_STEPS);

  const dueIn = typeof input.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.due) ? input.due : '';
  const due = dueIn && !Number.isNaN(parseDay(dueIn)) && daysBetween(today, dueIn) >= 1 && daysBetween(today, dueIn) <= 60 ? dueIn : nextLesson(today);

  return {
    raw: raw.trim().slice(0, 600),
    title,
    understood,
    formula,
    shape: input.shape === 'asWritten' ? 'asWritten' : 'upDown',
    keys,
    split,
    minutesPerKey,
    howTo,
    due,
    question: text(input.question, 200) || null,
    questionOptions: text(input.question, 200) ? readingOptions(input.questionOptions) : [],
  };
}

/** The first answer has to be the reading already taken: tapping it keeps the card as it is. */
function readingOptions(raw: unknown): string[] {
  const options = cleanOptions(raw);
  const first = Array.isArray(raw) && typeof raw[0] === 'string' ? raw[0].trim().replace(/\.$/, '') : '';
  return options[0] === first ? options : [];
}

// ─── Today's share ────────────────────────────────────────────────────────────

/** One logged card of an assignment (from session_log). */
export type AssignmentPlay = { key: string | null; day: string };

const PREFIX = 'assignment:';
/** The session_log id of one key's card (or the single card when it isn't key-based). */
export const assignmentCardId = (id: string, key: string | null) => routineId(`${PREFIX}${id}:${key ?? 'all'}`);
/** Which assignment and key a session_log id belongs to, if it's an assignment card. */
export function parseCardId(notionId: string): { id: string; key: string | null } | null {
  const m = /^routine:assignment:([^:]+):(.+)$/.exec(notionId);
  return m ? { id: m[1], key: m[2] === 'all' ? null : m[2] } : null;
}

export type TodayShare = {
  keys: (string | null)[]; // concert keys today; [null] when it isn't key-based
  minutesEach: number;
  covered: number; // keys played at least once since it was set
  total: number;
  round: number; // 1 = first time through the keys, 2 = going round again
};

/**
 * Today's keys and minutes. Spread: the keys not played yet, shared evenly over the days left
 * before the lesson (missed ones roll forward; once all are done it goes round again, longest
 * unplayed first). All: round and round the keys, the ones you skipped first. Either way at most
 * KEYS_PER_SESSION, with `maxNew` you haven't played. Today's own plays don't count, so the plan
 * stays the same if you open it twice in a day.
 */
export function todayShare(a: Pick<AssignmentDraft, 'keys' | 'split' | 'minutesPerKey' | 'due'>, plays: AssignmentPlay[], today: string, maxNew = NEW_KEYS_PER_SESSION): TodayShare {
  const before = plays.filter(p => p.day < today);
  if (!a.keys.length) return { keys: [null], minutesEach: a.minutesPerKey, covered: before.length ? 1 : 0, total: 1, round: 1 };

  const last: Record<string, string> = {};
  for (const p of before) if (p.key && (!last[p.key] || p.day > last[p.key])) last[p.key] = p.day;
  const covered = a.keys.filter(k => last[k]).length;

  let keys: string[];
  let round = 1;
  // Skipped keys lead, then the longest unplayed, so running out of time never drops the same ones
  if (a.split === 'all') keys = [...a.keys].sort((x, y) => (last[x] ?? '').localeCompare(last[y] ?? ''));
  else {
    let remaining = a.keys.filter(k => !last[k]);
    if (!remaining.length) {
      round = 2;
      // Stable sort: equal dates keep the playing order
      remaining = [...a.keys].sort((x, y) => (last[x] < last[y] ? -1 : last[x] > last[y] ? 1 : 0));
    }
    const daysLeft = Math.max(1, daysBetween(today, a.due));
    const n = round === 1 ? Math.ceil(remaining.length / daysLeft) : Math.max(1, Math.ceil(a.keys.length / Math.max(daysLeft, 1)));
    keys = remaining.slice(0, Math.max(1, n));
  }
  let fresh = 0;
  keys = keys.filter(k => last[k] || ++fresh <= maxNew).slice(0, KEYS_PER_SESSION);
  const minutesEach = Math.max(1, Math.min(a.minutesPerKey, Math.floor(MAX_BLOCK_MINUTES / Math.max(1, keys.length))));
  return { keys, minutesEach, covered, total: a.keys.length, round };
}

/** Plays of one assignment, from session_log rows. */
export function playsOf(rows: { notion_id: string; practiced_at: string }[], id: string): AssignmentPlay[] {
  return rows.flatMap(r => {
    const c = parseCardId(r.notion_id);
    return c && c.id === id ? [{ key: c.key, day: r.practiced_at }] : [];
  });
}

// ─── Notation ─────────────────────────────────────────────────────────────────

const SAX_LOW = 3 * 12 + 10; // written Bb3
const SAX_HIGH = 6 * 12 + 5; // written F6
const shiftOctave = (n: NotationNote, by: number): NotationNote => ({ ...n, key: n.key.replace(/\/(\d+)$/, (_, o) => `/${Number(o) + by}`) });

/**
 * The formula in one key, written pitch: a set of notes up then back down, or a line as written
 * ("-6" an octave below the root). Moved by an octave when that keeps it on the horn.
 */
export function assignmentNotation(formula: string, concertKey: string, shape: Shape = 'upDown'): NotationData | null {
  const tokens = formula.split(/\s+/).filter(Boolean);
  const s = spellFormula(concertKey, tokens.map(t => t.replace(/^-/, '')).join(' '));
  if (!s) return null;
  let notes = s.notes.map((n, i) => (tokens[i].startsWith('-') ? shiftOctave(n, -1) : n));
  if (shape === 'upDown') notes = [...notes, ...notes.slice(0, -1).reverse()];
  const abs = notes.map(n => notePosition(n).absolute);
  const lo = Math.min(...abs);
  const hi = Math.max(...abs);
  if (lo < SAX_LOW && hi + 12 <= SAX_HIGH) notes = notes.map(n => shiftOctave(n, 1));
  else if (hi > SAX_HIGH && lo - 12 >= SAX_LOW) notes = notes.map(n => shiftOctave(n, -1));
  return {
    lines: [{ notes }],
    concertLabel: '',
    writtenLabel: `${s.names.join(' ')} · ${s.writtenRoot}`,
  };
}

// Scoring with the mic: eighths, up to the pattern coach's default tempo
export const ASSIGNMENT_TARGET_BPM = 100;
/** What a scored key is filed under, where the pattern coach has its pattern's id. */
export const ASSIGNMENT_PATTERN = 'assignment';
/** The staff's notes as concert MIDI, in order. */
export const assignmentMidi = (n: NotationData): number[] => n.lines.flatMap(l => l.notes.map(x => soundingMidi(notePosition(x).absolute)));

/**
 * What the session player needs to show an assignment card. `keys` (concert, in playing order)
 * is set when one card holds several keys: the player steps through them, and the log writes one
 * play per key (see expandKeyCard).
 */
export type AssignmentCard = { id: string; formula: string | null; shape: Shape; howTo: string[]; keys?: string[] };

/** A key-set card's title with the keys it holds: up to three by name, more as a count. */
export const keySetTopic = (topic: string, keys: string[]) =>
  `${topic.replace(/ · [^·]*$/, '')} · ${keys.length <= 3 ? keys.map(k => keyLabel(k)).join(', ') : `${keys.length} keys`}`;

/** The id of a card that holds several keys of one assignment or broken-down item. */
export const keySetCardId = (id: string) => routineId(`${PREFIX}${id}:set`);

/**
 * Today's card for one assignment, in the brief's item shape (an array, for the callers that
 * spread it). One card however many keys today holds, so twelve keys don't become twelve cards:
 * the card names the keys and the player steps through them with each key's notation.
 */
export type AssignmentItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: true;
  routine: true;
  part: 'technique';
  key?: string;
  assignment: AssignmentCard;
};

export function assignmentItems(a: Assignment, share: TodayShare, from = 'From your teacher.'): AssignmentItem[] {
  const keys = share.keys.filter((k): k is string => !!k);
  const n = keys.length;
  const card = { id: a.id, formula: a.formula, shape: a.shape, howTo: a.howTo } satisfies AssignmentCard;
  const base = { isTechnique: true as const, routine: true as const, part: 'technique' as const };
  const sofar = share.total > 1 ? ` ${share.covered} of ${share.total} keys done so far.` : '';
  if (n <= 1) {
    const k = keys[0] ?? null;
    const label = k ? keyLabel(k, a.formula) : null;
    return [
      {
        ...base,
        notionId: assignmentCardId(a.id, k),
        // The title is as you read it; on its own ("D major scale") it's shown through shownTitle()
        topic: label ? `${a.title} · ${label}` : storedTitle(a.title),
        minutes: share.minutesEach,
        why: `${from}${sofar}`,
        ...(k ? { key: k } : {}),
        assignment: card,
      },
    ];
  }
  const labels = keys.map(k => keyLabel(k, a.formula));
  return [
    {
      ...base,
      notionId: keySetCardId(a.id),
      topic: `${a.title} · ${n <= 3 ? labels.join(', ') : `${n} keys`}`,
      minutes: share.minutesEach * n,
      why: `${from} ${n} keys today, about ${share.minutesEach} min each: ${labels.join(' ')}.${sofar}`,
      key: keys[0],
      assignment: { ...card, keys } satisfies AssignmentCard,
    },
  ];
}

/** A key-set card with fewer keys, when the session has less room than it asks for. */
export function trimKeyCard<T extends { minutes: number; assignment?: AssignmentCard }>(card: T, minutes: number): T | null {
  const keys = card.assignment?.keys;
  if (!keys?.length) return card.minutes <= minutes ? card : null;
  const each = card.minutes / keys.length;
  const fit = Math.floor(minutes / each);
  if (fit < 1) return null;
  if (fit >= keys.length) return card;
  return { ...card, minutes: Math.round(fit * each), assignment: { ...card.assignment!, keys: keys.slice(0, fit) } };
}

/**
 * A key-set card logged as one play per key it holds, so key coverage and "missed keys roll
 * forward" work as with one card per key. Minutes are shared out; the rating applies to each.
 */
export function expandKeyCard<T extends { id: string; minutesPracticed: number; key?: string; notes?: string }>(item: T, keys: string[] | undefined): (T & { key?: string })[] {
  const c = parseCardId(item.id);
  if (!c || c.key !== 'set' || !keys?.length) return [item];
  const each = item.minutesPracticed / keys.length;
  return keys.map((key, i) => ({
    ...item,
    id: assignmentCardId(c.id, key),
    key,
    minutesPracticed: Math.max(1, Math.round(each * (i + 1)) - Math.round(each * i)),
    ...(i > 0 ? { notes: undefined } : {}),
  }));
}

/**
 * True when a chat message reads like something to practise that should be broken down: a
 * teacher's assignment, or a line of three or more degrees ("1 3b 5 7b 6"). The Coach chat then
 * must answer with the breakdown card instead of a plain reply.
 */
export function looksLikePracticeWork(message: string): boolean {
  const degrees = message.match(/(^|[\s,])-?(bb|b|##|#|♭|♯)?(1[0-5]|[1-9])(bb|b|##|#|♭|♯)?(?=[\s,.]|$)/g) ?? [];
  if (degrees.length >= 3) return true;
  return /\b(teacher|assign(ed|ment)?|homework)\b/i.test(message);
}
