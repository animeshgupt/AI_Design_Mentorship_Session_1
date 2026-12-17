// The daily quiz's server side: which cards are due (quiz_cards in Supabase), what's new this
// week (your active goals and practice), and saving each answer. Without the quiz_cards table
// the quiz still runs, it just doesn't remember answers.

import { supabase } from './supabase';
import { fetchGoals, goalItems } from './goals';
import { fetchPracticeLog } from './notion';
import { fetchPatternProgress } from './patternProgress';
import { fetchProgress } from './tuneProgress';
import { findTune } from './tunesStore';
import { addDays, afterAnswer, streakOf, type Streak, buildCard, candidateKeys, dailyMix, missedMost, noteDrillKeys, practiceMix, shuffle, sectionOf, sectionStats, weakSpots, type QuizCard, type QuizRow, type QuizSection, type SectionStats, type TuneForQuiz } from './quiz';

const COLUMNS = 'card_key, kind, due_on, interval_days, ease, last_result, reps, lapses, introduced_on, last_seen_on';

function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find the table/i.test(error.message ?? ''));
}

export async function fetchQuizRows(): Promise<{ configured: boolean; rows: QuizRow[] }> {
  const { data, error } = await supabase.from('quiz_cards').select(COLUMNS);
  if (error) {
    if (isMissingTable(error)) return { configured: false, rows: [] };
    throw error;
  }
  return { configured: true, rows: (data ?? []) as QuizRow[] };
}

/**
 * Save one answer: right moves the card up the spacing ladder, wrong sends it back to 1 day.
 * `practice`: a free-practice answer moves the spacing too, but doesn't count toward today's quiz.
 */
export async function saveQuizAnswer(cardKey: string, right: boolean, today: string, practice = false): Promise<{ saved: boolean; row: QuizRow }> {
  const { configured, rows } = await fetchQuizRows();
  const row = afterAnswer(rows.find(r => r.card_key === cardKey) ?? null, cardKey, right, today, { practice });
  if (!configured) return { saved: false, row };
  const { error } = await supabase.from('quiz_cards').upsert(row, { onConflict: 'card_key' });
  if (error) {
    if (isMissingTable(error)) return { saved: false, row };
    throw error;
  }
  return { saved: true, row };
}

async function tunesFor(ids: string[]): Promise<Record<string, TuneForQuiz>> {
  const out: Record<string, TuneForQuiz> = {};
  for (const id of new Set(ids)) {
    const t = await findTune(id);
    if (t?.chordChanges.length) out[id] = { id: t.id, title: t.title, chordChanges: t.chordChanges };
  }
  return out;
}

/** New card keys from your active goals and this week's practice. */
async function weekCandidates(today: string): Promise<{ candidates: string[]; tunes: Record<string, TuneForQuiz> }> {
  const weekAgo = addDays(today, -7);
  const [{ goals }, log, patterns, ladder] = await Promise.all([
    fetchGoals().catch(() => ({ goals: [] })),
    fetchPracticeLog().catch(() => []),
    fetchPatternProgress().catch(() => ({ configured: false, rows: [] })),
    fetchProgress().catch(() => ({ configured: false, rows: [] })),
  ]);
  const active = goals.filter(g => g.status === 'active');
  const tunes = await tunesFor(active.filter(g => g.kind === 'tune' && g.tuneId).map(g => g.tuneId!));
  const keysThisWeek: Record<string, string[]> = {};
  const patternsThisWeek: Record<string, string[]> = {};
  for (const g of active.filter(g => g.kind === 'skill')) {
    const ids = new Set(goalItems(g, log).map(i => i.id));
    const recent = patterns.rows.filter(r => ids.has(r.itemId) && r.updatedAt.slice(0, 10) >= weekAgo).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    keysThisWeek[g.id] = [...new Set(recent.map(r => r.writtenKey))];
    patternsThisWeek[g.id] = [...new Set(recent.map(r => r.pattern))];
  }
  const barsThisWeek: Record<string, number[]> = {};
  for (const r of ladder.rows.filter(r => r.completedAt.slice(0, 10) >= weekAgo && tunes[r.tuneId])) {
    const end = r.endBar || Math.min(8, tunes[r.tuneId].chordChanges.length);
    const bars = (barsThisWeek[r.tuneId] ??= []);
    for (let b = Math.max(1, r.startBar || 1); b <= end && bars.length < 16; b++) if (!bars.includes(b)) bars.push(b);
  }
  return { candidates: candidateKeys({ goals: active, keysThisWeek, barsThisWeek, patternsThisWeek, tunes }), tunes };
}

// ─── Streak: the days you finished today's set (quiz_days) ────────────────────

/** The streak, or null without the quiz_days table (the page then just doesn't show one). */
export async function quizStreak(today: string): Promise<Streak | null> {
  const { data, error } = await supabase.from('quiz_days').select('day');
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return streakOf((data ?? []).map(r => String(r.day).slice(0, 10)), today);
}

/** Today's set is finished: record the day (once; a later round only updates the counts upward). */
export async function markQuizDay(today: string, cards: number, correct: number): Promise<Streak | null> {
  const { data: existing, error: readError } = await supabase.from('quiz_days').select('day, cards, correct').eq('day', today);
  if (readError) {
    if (isMissingTable(readError)) return null;
    throw readError;
  }
  const prev = existing?.[0] as { cards: number; correct: number } | undefined;
  const row = { day: today, cards: Math.max(cards, prev?.cards ?? 0), correct: Math.max(correct, prev?.correct ?? 0), completed_at: new Date().toISOString() };
  const { error } = await supabase.from('quiz_days').upsert(row, { onConflict: 'day' });
  if (error) {
    if (isMissingTable(error)) return null;
    throw error;
  }
  return quizStreak(today);
}

export type TodaysQuiz = { configured: boolean; cards: QuizCard[]; answeredToday: number; done: boolean; streak: Streak | null };

/** Today's quiz (round 0), or another round. */
export async function todaysQuiz(today: string, round = 0): Promise<TodaysQuiz> {
  const [{ configured, rows }, { candidates, tunes }, streak] = await Promise.all([
    fetchQuizRows(),
    weekCandidates(today),
    quizStreak(today).catch(() => null), // a streak problem never stops the quiz
  ]);
  await addSavedTunes(rows, tunes);
  const keys = dailyMix({ rows, candidates, today, round });
  const cards = keys.map(k => buildCard(k, tunes)).filter((c): c is QuizCard => !!c);
  const answeredToday = rows.filter(r => r.last_seen_on === today).length;
  return { configured, cards, answeredToday, done: round === 0 && cards.length === 0, streak };
}

/** Free practice: a round of `count` cards in one section, mixed, or your weak spots. */
export async function practiceRound(today: string, section: QuizSection | 'mixed' | 'weak' | 'notes', count: number, round = 0): Promise<{ configured: boolean; cards: QuizCard[] }> {
  if (section === 'notes') {
    // Name the note by ear: due ones first, then the rest in a new order each round
    const { configured, rows } = await fetchQuizRows();
    const due = rows.filter(r => r.card_key.startsWith('hear:note:') && r.due_on <= today).map(r => r.card_key);
    const keys = [...new Set([...shuffle(due, `${today}:${round}`), ...shuffle(noteDrillKeys(), `${today}:notes:${round}`)])];
    return { configured, cards: keys.slice(0, count).map(k => buildCard(k)).filter((c): c is QuizCard => !!c) };
  }
  const [{ configured, rows }, { candidates, tunes }] = await Promise.all([fetchQuizRows(), weekCandidates(today)]);
  await addSavedTunes(rows, tunes);
  if (section === 'weak') {
    const cards = missedMost(rows, count).map(r => buildCard(r.card_key, tunes)).filter((c): c is QuizCard => !!c);
    return { configured, cards };
  }
  // Ask for extra in case a saved card's tune can't be loaded any more
  const keys = practiceMix({ rows, candidates, section, count: count + 5, today, round });
  const cards = keys.map(k => buildCard(k, tunes)).filter((c): c is QuizCard => !!c).slice(0, count);
  return { configured, cards };
}

export type WeakSpot = { key: string; topic: string; misses: number; section: QuizSection };
export type QuizOverview = TodaysQuiz & { stats: SectionStats[]; weak: WeakSpot[] };

/** The Quiz page: today's daily set, per section what's due and last week's accuracy, and the 3 most-missed cards. */
export async function quizOverview(today: string): Promise<QuizOverview> {
  const [daily, { rows }] = await Promise.all([todaysQuiz(today, 0), fetchQuizRows()]);
  const tunes: Record<string, TuneForQuiz> = {};
  await addSavedTunes(rows, tunes);
  const weak = missedMost(rows, 3).map(r => ({ key: r.card_key, topic: buildCard(r.card_key, tunes)?.topic ?? r.card_key, misses: r.lapses, section: sectionOf(r.card_key) }));
  return { ...daily, stats: sectionStats(rows, today), weak };
}

// Saved cards may be for tunes no longer in a goal: load those too
const TUNE_KEY = /^(connect:bar|seqp:tune):([^:]+)/;
async function addSavedTunes(rows: QuizRow[], tunes: Record<string, TuneForQuiz>) {
  const ids = rows.map(r => TUNE_KEY.exec(r.card_key)?.[2]).filter((id): id is string => !!id && !tunes[id]);
  Object.assign(tunes, await tunesFor(ids));
}

/** The weekly review's quiz weak spots (missed twice or more). Empty without the table. */
export async function quizWeakSpots(): Promise<{ topic: string; misses: number }[]> {
  const { rows } = await fetchQuizRows().catch(() => ({ rows: [] as QuizRow[] }));
  const weak = rows.filter(r => r.lapses >= 2);
  if (!weak.length) return [];
  const tunes: Record<string, TuneForQuiz> = {};
  await addSavedTunes(weak, tunes);
  return weakSpots(weak, tunes).slice(0, 8).map(({ topic, misses }) => ({ topic, misses }));
}
