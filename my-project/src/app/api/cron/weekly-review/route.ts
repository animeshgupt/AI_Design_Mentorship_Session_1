import { NextResponse, type NextRequest } from 'next/server';
import { runWeeklyReview } from '@/lib/coach/weeklyStore';
import { asPerson, everyone } from '@/lib/supabase';

// The weekly review, by itself, before the Thursday lesson (about 5 PM): Vercel's cron calls this
// Thursday morning (see vercel.json), so it's ready by noon. Vercel sends CRON_SECRET as a bearer
// token; nothing else may run it. Each person's review sees only their own practice.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const people = await everyone();
  const runs = await Promise.allSettled(people.map(id => asPerson(id, () => runWeeklyReview('auto'))));
  for (const r of runs) if (r.status === 'rejected') console.error('A weekly review failed:', r.reason);
  const done = runs.filter(r => r.status === 'fulfilled' && r.value).length;
  if (done < people.length) return NextResponse.json({ error: `The coach did ${done} of ${people.length} reviews`, done }, { status: 502 });
  return NextResponse.json({ ok: true, done });
}
