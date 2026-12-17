import { NextRequest, NextResponse } from 'next/server';
import { saveQuizAnswer, todaysQuiz } from '@/lib/quizStore';
import { parseDateKey, localDateKey } from '@/lib/dates';

// The daily quiz.
//   GET  ?today=YYYY-MM-DD&round=0 → today's cards (round 1, 2… for "One more round")
//   POST { key, right, today }     → saves the answer and returns when the card is due next

export async function GET(req: NextRequest) {
  const today = parseDateKey(req.nextUrl.searchParams.get('today')) ?? localDateKey();
  const round = Math.max(0, Math.min(10, Number(req.nextUrl.searchParams.get('round')) || 0));
  try {
    return NextResponse.json(await todaysQuiz(today, round));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load the quiz' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const body: { key?: string; right?: boolean; today?: string } = await req.json().catch(() => ({}));
  if (typeof body.key !== 'string' || typeof body.right !== 'boolean') {
    return NextResponse.json({ error: 'key and right are required' }, { status: 400 });
  }
  try {
    const { saved, row } = await saveQuizAnswer(body.key, body.right, parseDateKey(body.today) ?? localDateKey());
    return NextResponse.json({ saved, dueOn: row.due_on, intervalDays: row.interval_days });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the answer' }, { status: 500 });
  }
}
