import { NextResponse, type NextRequest } from 'next/server';
import { runWeeklyReview } from '@/lib/coach/weeklyStore';

// The weekly review, by itself, before the Thursday lesson (about 5 PM): Vercel's cron calls this
// Thursday morning (see vercel.json), so it's ready by noon. Vercel sends CRON_SECRET as a bearer
// token; nothing else may run it.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const review = await runWeeklyReview('auto');
  if (!review) return NextResponse.json({ error: "The coach couldn't do the review" }, { status: 502 });
  return NextResponse.json({ ok: true, id: review.id, proposals: review.proposals.length });
}
