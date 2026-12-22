import { NextRequest, NextResponse } from 'next/server';
import { markQuizDay, practiceRound, quizOverview, saveQuizAnswer, todaysQuiz } from '@/lib/quizStore';
import { parseDateKey, userDay } from '@/lib/dates';
import { SECTIONS, type QuizSection } from '@/lib/quiz';
import { withPlayer } from '@/lib/playerServer';

// The quiz.
//   GET  ?today=YYYY-MM-DD&round=0                 → today's daily cards (round 1, 2… for "One more round")
//   GET  ?today&overview=1                         → the daily set plus each section's due count and accuracy
//   GET  ?today&mode=practice&section=ear&count=10 → a free-practice round (section: notation, ear, sequences, mixed, weak)
//   POST { key, right, today, practice? }          → saves the answer and returns when the card is due next
//   POST { finished: { cards, correct }, today }    → today's set is done: records the day, returns the streak

export const GET = withPlayer(async (req: NextRequest) => {
  const q = req.nextUrl.searchParams;
  const today = parseDateKey(q.get('today')) ?? userDay(req).today;
  const round = Math.max(0, Math.min(50, Number(q.get('round')) || 0));
  try {
    if (q.get('overview')) return NextResponse.json(await quizOverview(today));
    if (q.get('mode') === 'practice') {
      const s = q.get('section') ?? 'mixed';
      const section = s === 'mixed' || s === 'weak' || SECTIONS.some(x => x.id === s) ? (s as QuizSection | 'mixed' | 'weak') : 'mixed';
      const count = Number(q.get('count')) === 10 ? 10 : 5;
      return NextResponse.json(await practiceRound(today, section, count, round));
    }
    return NextResponse.json(await todaysQuiz(today, round));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load the quiz' }, { status: 500 });
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  const body: { key?: string; right?: boolean; today?: string; practice?: boolean; finished?: { cards?: number; correct?: number } } = await req.json().catch(() => ({}));
  if (body.finished) {
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0);
    try {
      const streak = await markQuizDay(parseDateKey(body.today) ?? userDay(req).today, n(body.finished.cards), n(body.finished.correct));
      return NextResponse.json({ saved: !!streak, streak });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the day' }, { status: 500 });
    }
  }
  if (typeof body.key !== 'string' || typeof body.right !== 'boolean') {
    return NextResponse.json({ error: 'key and right are required' }, { status: 400 });
  }
  try {
    const { saved, row } = await saveQuizAnswer(body.key, body.right, parseDateKey(body.today) ?? userDay(req).today, body.practice === true);
    return NextResponse.json({ saved, dueOn: row.due_on, intervalDays: row.interval_days });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the answer' }, { status: 500 });
  }
});
