import { NextResponse, type NextRequest } from 'next/server';
import { saveDecisions } from '@/lib/coach/decisions';
import { latestWeeklyReview, runWeeklyReview } from '@/lib/coach/weeklyStore';
import { userDay } from '@/lib/dates';
import type { Proposal } from '@/lib/coach/tools';
import { withPlayer } from '@/lib/playerServer';

export const maxDuration = 60;

// The latest weekly review (the one before your lesson, or one you asked for), from the last 7 days.
//   → { review: { id, createdAt, source, summary, proposals } | null }
export const GET = withPlayer(async () => {
  try {
    return NextResponse.json({ review: await latestWeeklyReview(7) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
});

// Apply a suggestion, or run a review now (no button does that any more; the one before your lesson is the usual one).
//   {}                → { proposals: [{ id, label, reason, proposal }], summary } (kept for the Coach panel; nothing applied)
//   { apply: proposal } → saved as an applied decision; the coach reads it before later sessions
export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const body = await req.json().catch(() => ({}));
    if (body.apply) {
      const [saved] = await saveDecisions('weekly', [body.apply as Proposal]);
      return NextResponse.json({ saved });
    }
    const review = await runWeeklyReview('asked', userDay(req));
    if (!review) return NextResponse.json({ error: "The coach couldn't do a review just now. Try again in a minute." }, { status: 502 });
    return NextResponse.json({ summary: review.summary, proposals: review.proposals, createdAt: review.createdAt });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
});
