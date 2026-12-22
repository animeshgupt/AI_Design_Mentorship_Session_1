// The tune learning ladder: the steps (rungs) for learning a standard, from common jazz
// teaching practice — listen, sing, melody by ear, roots, guide tones, arpeggios, play it
// over the recording from memory, other keys, improvise, then review on a spaced schedule.
// Some rungs are for the whole tune, the rest are done part by part (A, B…). Code picks the
// next rung and part; progress is stored per rung + part (see tuneProgress.ts). Client-safe.
//
// Spread over sessions: Listen is homework between sessions (it never blocks the ladder);
// each session does one NEW step plus a short RECAP of the last one finished, with at most
// 2 new steps a day. Melody and harmony interleave: once a part's melody is in, its roots,
// guide tones and arpeggios are scheduled alongside the next part's melody.

import { writtenChord } from './chords';
import { formParts, type FormPart, type TuneStage } from './tuneStage';

export type RungId =
  | 'listen'
  | 'sing'
  | 'melody'
  | 'roots'
  | 'guides'
  | 'arpeggios'
  | 'recording'
  | 'keys'
  | 'improv';

export type Rung = { id: RungId; name: string; scope: 'tune' | 'part' };

// In ladder order (1–9); Review (10) comes after all of them and is a schedule, not a rung
export const RUNGS: Rung[] = [
  { id: 'listen', name: 'Listen', scope: 'tune' },
  { id: 'sing', name: 'Sing', scope: 'part' },
  { id: 'melody', name: 'Melody by ear', scope: 'part' },
  { id: 'roots', name: 'Roots', scope: 'part' },
  { id: 'guides', name: 'Guide tones', scope: 'part' },
  { id: 'arpeggios', name: 'Arpeggios', scope: 'part' },
  { id: 'recording', name: 'Over the recording', scope: 'tune' },
  { id: 'keys', name: 'Other keys', scope: 'tune' },
  { id: 'improv', name: 'Improv', scope: 'part' },
];
export const REVIEW_NAME = 'Review';
export const rungOf = (id: string) => RUNGS.find(r => r.id === id);

// Review after the ladder: days after finishing (or the last review) for each review
export const REVIEW_DAYS = [3, 7, 21, 60];
export const reviewRung = (n: number) => `review-${n}`; // n = 1…4

/** A part of the form, or the whole tune (0–0). */
export type Span = { startBar: number; endBar: number };
export const WHOLE: Span = { startBar: 0, endBar: 0 };
export const progressKey = (rung: string, span: Span) => `${rung}:${span.startBar}-${span.endBar}`;

export type ProgressRow = { tuneId: string; startBar: number; endBar: number; rung: string; completedAt: string };

/** The parts you learn one by one: each distinct section once (the first A stands for every A). */
export function learningParts(chordChanges: string[]): FormPart[] {
  const parts = formParts(chordChanges);
  const seen = new Set<string>();
  return parts.filter(p => {
    if (!/^[A-Z]$/.test(p.label)) return true; // blues thirds and odd forms: every part
    if (seen.has(p.label)) return false;
    seen.add(p.label);
    return true;
  });
}

export type Step = { rung: Rung; part: FormPart | null }; // part null: the whole tune

/**
 * The session steps in order (Listen is homework, not here). Melody and harmony take turns:
 * a melody step (Sing, then Melody by ear, part by part), then a harmony step (Roots, Guide
 * tones, Arpeggios) for a part whose melody is already in — e.g. A Sing, A Melody, A Roots,
 * B Sing, A Guide tones, B Melody… Then Over the recording (every part has melody and guide
 * tones by then), Other keys, and Improv part by part.
 */
export function sessionSteps(parts: FormPart[]): Step[] {
  const r = (id: RungId) => rungOf(id)!;
  const melodyQ: Step[] = parts.flatMap(p => [{ rung: r('sing'), part: p }, { rung: r('melody'), part: p }]);
  const harmonyQ: Step[] = parts.flatMap(p => (['roots', 'guides', 'arpeggios'] as RungId[]).map(id => ({ rung: r(id), part: p })));
  const out: Step[] = [];
  const melodyIn = new Set<string>(); // parts whose Melody by ear is scheduled
  let melodyTurn = true;
  while (melodyQ.length || harmonyQ.length) {
    const h = harmonyQ.findIndex(s => melodyIn.has(s.part!.label + s.part!.startBar));
    const takeMelody: boolean = melodyQ.length > 0 && (melodyTurn || h < 0);
    if (takeMelody) {
      const s = melodyQ.shift()!;
      if (s.rung.id === 'melody') melodyIn.add(s.part!.label + s.part!.startBar);
      out.push(s);
    } else if (h >= 0) out.push(harmonyQ.splice(h, 1)[0]);
    else break;
    melodyTurn = !takeMelody;
  }
  return [
    ...out,
    { rung: r('recording'), part: null },
    { rung: r('keys'), part: null },
    ...parts.map(p => ({ rung: r('improv'), part: p })),
  ];
}

/** Every step, Listen included (for progress counts and the ladder display). */
export function ladderSteps(parts: FormPart[]): Step[] {
  return [{ rung: rungOf('listen')!, part: null }, ...sessionSteps(parts)];
}

export const stepKey = (s: Step) => progressKey(s.rung.id, s.part ?? WHOLE);

export function partLabel(part: FormPart | null): string {
  if (!part) return 'the whole tune';
  return /^[A-Z]$/.test(part.label) ? `${part.label} section` : `bars ${part.startBar}–${part.endBar}`;
}

export type LadderState = {
  steps: Step[];
  done: number; // steps done (Listen included)
  total: number;
  next: Step | null; // today's NEW step; null: every session step done
  remaining: Step[]; // session steps not done, in order
  recap: Step | null; // the most recent step finished (not Listen): a short recap
  listened: boolean; // the Listen homework is done
  newToday: number; // new steps finished today (the daily cap is 2)
  reviewsDone: number; // 0–4
  reviewDue: string | null; // YYYY-MM-DD the next review is due, once the ladder is done
  stage: TuneStage; // Melody → Backing → Improv, worked out from the steps done (see stageOf)
};

/**
 * The tune's stage, read off the ladder rather than stored: Melody until Sing and Melody by ear
 * are done for every part, then Backing until Over the recording and Other keys are done too,
 * then Improv. It only moves forward, as the steps do.
 */
export function stageOf(steps: Step[], isDone: (s: Step) => boolean): TuneStage {
  const left = (ids: RungId[]) => steps.some(s => ids.includes(s.rung.id) && !isDone(s));
  if (left(['listen', 'sing', 'melody'])) return 'Melody';
  if (left(['roots', 'guides', 'arpeggios', 'recording', 'keys'])) return 'Backing';
  return 'Improv';
}

export const NEW_STEPS_PER_DAY = 2;

/** YYYY-MM-DD in local time. */
export function dayKey(d: Date | string): string {
  const x = typeof d === 'string' ? new Date(d) : d;
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/** Where a tune is on the ladder, from its progress rows. */
export function ladderState(
  chordChanges: string[],
  rows: Pick<ProgressRow, 'startBar' | 'endBar' | 'rung' | 'completedAt'>[],
  today: string = dayKey(new Date())
): LadderState {
  const steps = ladderSteps(learningParts(chordChanges));
  const doneKeys = new Set(rows.map(r => progressKey(r.rung, r)));
  const done = steps.filter(s => doneKeys.has(stepKey(s))).length;
  const remaining = steps.filter(s => s.rung.id !== 'listen' && !doneKeys.has(stepKey(s)));
  const next = remaining[0] ?? null;
  const listened = doneKeys.has(progressKey('listen', WHOLE));
  const finished = rows
    .filter(r => rungOf(r.rung) && r.rung !== 'listen')
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  const last = finished[0];
  const recap = last ? steps.find(s => stepKey(s) === progressKey(last.rung, last)) ?? null : null;
  const newToday = finished.filter(r => dayKey(r.completedAt) === today).length;
  const reviews = rows.filter(r => /^review-\d$/.test(r.rung));
  const reviewsDone = reviews.length;
  let reviewDue: string | null = null;
  if (!next && reviewsDone < REVIEW_DAYS.length) {
    // Counted from the last review, or from when the last rung was finished
    const last = rows.map(r => r.completedAt).sort().at(-1);
    if (last) {
      const d = new Date(last);
      d.setDate(d.getDate() + REVIEW_DAYS[reviewsDone]);
      reviewDue = d.toISOString().slice(0, 10);
    }
  }
  const stage = stageOf(steps, s => doneKeys.has(stepKey(s)));
  return { steps, done, total: steps.length, next, remaining, recap, listened, newToday, reviewsDone, reviewDue, stage };
}

/** "B section, Roots" / "the whole tune, Listen" — for goal cards and the plan. */
export function stepText(step: Step | null): string {
  if (!step) return 'All rungs done';
  return step.part ? `${partLabel(step.part)}, ${step.rung.name}` : `${step.rung.name} (whole tune)`;
}

// ─── Tools for the rungs: roots, guide-tone line, arpeggios, other keys ─────────

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function pc(name: string): number | null {
  const m = /^([A-G])([#b]*)/.exec(name);
  if (!m) return null;
  const acc = [...m[2]].reduce((n, c) => n + (c === '#' ? 1 : -1), 0);
  return (((LETTER_PC[m[1]] + acc) % 12) + 12) % 12;
}

/** A concert Harte chord moved by some semitones ("D:min7" +5 → "G:min7"). */
export function transposeChord(harte: string, semitones: number): string {
  const m = /^([A-G][#b]?)(.*)$/.exec(harte);
  if (!m) return harte;
  const p = pc(m[1]);
  if (p === null) return harte;
  const n = (((p + semitones) % 12) + 12) % 12;
  return (m[1].includes('#') ? SHARP_NAMES : FLAT_NAMES)[n] + m[2].replace(/\/.*$/, '');
}

export type ChordTools = { symbol: string; root: string; tones: string[]; guide: string };

/**
 * For each chord: its written symbol, root and chord tones, and a guide-tone line — the 3rd or
 * 7th of each chord, whichever is nearest the previous note (smooth voice leading).
 */
export function chordTools(chords: string[]): ChordTools[] {
  let prev: number | null = null;
  return chords.map(c => {
    const w = writtenChord(c);
    if (!w) return { symbol: c, root: '', tones: [], guide: '' };
    const options = w.guideTones.length ? w.guideTones : w.tones.slice(1, 2); // triads: the 3rd
    let guide = options[0] ?? '';
    if (prev !== null && options.length > 1) {
      const dist = (n: string) => {
        const d = Math.abs((pc(n) ?? 0) - prev!);
        return Math.min(d, 12 - d);
      };
      guide = [...options].sort((a, b) => dist(a) - dist(b))[0];
    }
    prev = pc(guide);
    return { symbol: w.symbol, root: w.tones[0] ?? '', tones: w.tones, guide };
  });
}

/** The chords of some bars, in order, one entry per chord change ("%" and repeats skipped). */
export function chordsOfBars(chordChanges: string[], span: Span): { bar: number; chord: string }[] {
  const out: { bar: number; chord: string }[] = [];
  let last = '';
  const from = span.startBar || 1;
  const to = span.endBar || chordChanges.length;
  for (let b = from; b <= to; b++) {
    for (const t of (chordChanges[b - 1] ?? '').split(/\s+/)) {
      if (!t || t === '%' || t === last) continue;
      out.push({ bar: b, chord: t });
      last = t;
    }
  }
  return out;
}

// Other keys: two keys the coach picks — up a 4th and down a whole step from the tune's key,
// so the shapes move to fresh fingerings without jumping to extremes
export const OTHER_KEY_SHIFTS = [5, -2];

// ─── Pacing: spreading the steps over weeks ─────────────────────────────────────

/**
 * The share of sessions a goal in this slot gets (slots take turns 1, 2, 1, 3): with three
 * active goals slot 1 gets 1/2 and slots 2 and 3 get 1/4 each. Up next (slot -1): none.
 */
export function slotShare(slot: number, activeCount: number): number {
  if (slot < 0 || activeCount < 1) return 0;
  const turns = [0, 1, 0, 2].filter(i => i < Math.max(1, Math.min(3, activeCount)));
  return turns.filter(i => i === slot).length / turns.length;
}

export type PacePlan = {
  sessionsPerWeek: number; // sessions on this goal a week
  stepsPerWeek: number;
  weeks: { label: string; text: string }[];
  weeksTotal: number;
  finishBy: string | null; // YYYY-MM-DD at this pace
  status: 'ahead' | 'on-track' | 'behind' | null; // only with a target date
  suggestedDate: string | null; // when behind: a date that fits one new step a session
};

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

/** "Sing A, B · Melody by ear A · Roots A" for a week's steps. */
export function summarizeSteps(steps: Step[]): string {
  const groups: { name: string; parts: string[] }[] = [];
  for (const s of steps) {
    const g = groups.find(x => x.name === s.rung.name) ?? groups[groups.push({ name: s.rung.name, parts: [] }) - 1];
    if (s.part) g.parts.push(/^[A-Z]$/.test(s.part.label) ? s.part.label : `bars ${s.part.label}`);
  }
  return groups.map(g => (g.parts.length ? `${g.name} ${g.parts.join(', ')}` : g.name)).join(' · ');
}

/**
 * A week-by-week plan for the steps left. One new step a session; with a target date, the pace
 * that fits it (never more than 2 a session — if that still doesn't fit, it's "behind" and
 * suggests a later date instead of cramming).
 */
export function pacePlan<T = Step>(opts: {
  remaining: T[];
  done: number;
  total: number;
  today: string;
  targetDate: string | null;
  startedOn: string | null; // when the goal was set (for ahead/behind)
  practiceDaysPerWeek: number; // your sessions a week, all goals
  share: number; // this goal's share of them (slotShare)
  perSession?: number; // new steps a session at the normal pace (tunes 1; pattern keys 3)
  maxPerSession?: number; // the most a session takes to meet a date (tunes 2; pattern keys 4)
  summarize?: (steps: T[]) => string; // a week's steps in words
}): PacePlan {
  const per = opts.perSession ?? 1;
  const max = opts.maxPerSession ?? NEW_STEPS_PER_DAY;
  const summarize = opts.summarize ?? ((s: T[]) => summarizeSteps(s as unknown as Step[]));
  const sessionsPerWeek = Math.max(1, Math.round(opts.practiceDaysPerWeek * opts.share));
  const left = opts.remaining.length;
  let stepsPerWeek = sessionsPerWeek * per;
  let status: PacePlan['status'] = null;
  let suggestedDate: string | null = null;
  if (opts.targetDate && left > 0) {
    const days = Math.max(1, Math.round((new Date(`${opts.targetDate}T12:00:00`).getTime() - new Date(`${opts.today}T12:00:00`).getTime()) / 86_400_000));
    const weeksLeft = Math.max(1, Math.ceil(days / 7));
    const needed = Math.ceil(left / weeksLeft);
    if (needed > sessionsPerWeek * max) {
      status = 'behind';
      suggestedDate = addDays(opts.today, Math.ceil(left / (sessionsPerWeek * per)) * 7);
    } else {
      stepsPerWeek = Math.max(1, needed);
      // Ahead or behind where an even pace from the start would be by now
      if (opts.startedOn && opts.startedOn < opts.today) {
        const span = Math.max(1, (new Date(`${opts.targetDate}T12:00:00`).getTime() - new Date(`${opts.startedOn}T12:00:00`).getTime()) / 86_400_000);
        const elapsed = (new Date(`${opts.today}T12:00:00`).getTime() - new Date(`${opts.startedOn}T12:00:00`).getTime()) / 86_400_000;
        const expected = (opts.total * elapsed) / span;
        status = opts.done >= expected + 2 ? 'ahead' : opts.done < expected - 2 ? 'behind' : 'on-track';
        if (status === 'behind' && needed > sessionsPerWeek * per) suggestedDate = addDays(opts.today, Math.ceil(left / (sessionsPerWeek * per)) * 7);
      } else status = 'on-track';
    }
  }
  const weeks: { label: string; text: string }[] = [];
  for (let i = 0; i * stepsPerWeek < left; i++) {
    weeks.push({ label: `Week ${i + 1}`, text: summarize(opts.remaining.slice(i * stepsPerWeek, (i + 1) * stepsPerWeek)) });
  }
  return {
    sessionsPerWeek,
    stepsPerWeek,
    weeks,
    weeksTotal: weeks.length,
    finishBy: left ? addDays(opts.today, weeks.length * 7) : null,
    status,
    suggestedDate,
  };
}
