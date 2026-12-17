// The daily quiz's server side: which cards are due (quiz_cards in Supabase), what's new this
// week (your active goals and practice), and saving each answer. Without the quiz_cards table
// the quiz still runs, it just doesn't remember answers.

import { supabase } from './supabase';
import { fetchGoals, goalItems } from './goals';
import { fetchPracticeLog } from './notion';
import { fetchPatternProgress } from './patternProgress';
import { fetchProgress } from './tuneProgress';
import { findTune } from './tunesStore';
import { addDays, afterAnswer, buildCard, candidateKeys, dailyMix, weakSpots, type QuizCard, type QuizRow, type TuneForQuiz } from './quiz';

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

/** Save one answer: right moves the card up the spacing ladder, wrong sends it back to 1 day. */
export async function saveQuizAnswer(cardKey: string, right: boolean, today: string): Promise<{ saved: boolean; row: QuizRow }> {
  const { configured, rows } = await fetchQuizRows();
  const row = afterAnswer(rows.find(r => r.card_key === cardKey) ?? null, cardKey, right, today);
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
  for (const g of active.filter(g => g.kind === 'skill')) {
    const ids = new Set(goalItems(g, log).map(i => i.id));
    keysThisWeek[g.id] = [
      ...new Set(
        patterns.rows
          .filter(r => ids.has(r.itemId) && r.updatedAt.slice(0, 10) >= weekAgo)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map(r => r.writtenKey)
      ),
    ];
  }
  const barsThisWeek: Record<string, number[]> = {};
  for (const r of ladder.rows.filter(r => r.completedAt.slice(0, 10) >= weekAgo && tunes[r.tuneId])) {
    const end = r.endBar || Math.min(8, tunes[r.tuneId].chordChanges.length);
    const bars = (barsThisWeek[r.tuneId] ??= []);
    for (let b = Math.max(1, r.startBar || 1); b <= end && bars.length < 16; b++) if (!bars.includes(b)) bars.push(b);
  }
  return { candidates: candidateKeys({ goals: active, keysThisWeek, barsThisWeek, tunes }), tunes };
}

export type TodaysQuiz = { configured: boolean; cards: QuizCard[]; answeredToday: number; done: boolean };

/** Today's quiz (round 0), or another round. */
export async function todaysQuiz(today: string, round = 0): Promise<TodaysQuiz> {
  const [{ configured, rows }, { candidates, tunes }] = await Promise.all([fetchQuizRows(), weekCandidates(today)]);
  // Due cards may be for tunes no longer in a goal: load those too
  const tuneIds = rows.filter(r => r.card_key.startsWith('connect:bar:')).map(r => r.card_key.split(':')[2]);
  Object.assign(tunes, await tunesFor(tuneIds.filter(id => !tunes[id])));
  const keys = dailyMix({ rows, candidates, today, round });
  const cards = keys.map(k => buildCard(k, tunes)).filter((c): c is QuizCard => !!c);
  const answeredToday = rows.filter(r => r.last_seen_on === today).length;
  return { configured, cards, answeredToday, done: round === 0 && cards.length === 0 };
}

/** The weekly review's quiz weak spots (missed twice or more). Empty without the table. */
export async function quizWeakSpots(): Promise<{ topic: string; misses: number }[]> {
  const { rows } = await fetchQuizRows().catch(() => ({ rows: [] as QuizRow[] }));
  const weak = rows.filter(r => r.lapses >= 2);
  if (!weak.length) return [];
  const tunes = await tunesFor(weak.filter(r => r.card_key.startsWith('connect:bar:')).map(r => r.card_key.split(':')[2]));
  return weakSpots(weak, tunes).slice(0, 8).map(({ topic, misses }) => ({ topic, misses }));
}
