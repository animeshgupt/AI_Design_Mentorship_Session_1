import { NextResponse, type NextRequest } from 'next/server';
import { latestWeeklyReview, runWeeklyReview } from '@/lib/coach/weeklyStore';
import { localDateKey } from '@/lib/dates';
import { PERSON_COLUMNS, toPerson } from '@/lib/people';
import { asPlayer } from '@/lib/playerServer';
import { reviewDue, runStart } from '@/lib/reviewSchedule';
import { asPerson, everyone } from '@/lib/supabase';

// The weekly review, by itself, before each person's lesson: Vercel's cron calls this twice a day
// (see vercel.json and reviewSchedule.ts), and each run does the people whose lesson is next.
// Vercel sends CRON_SECRET as a bearer token; nothing else may run it. Each person's review sees
// only their own practice.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const now = Date.now();
  const due = ((await everyone(PERSON_COLUMNS)) as Parameters<typeof toPerson>[0][])
    .map(toPerson)
    .flatMap(p => (p.instrument && reviewDue(p, now) ? [{ ...p, instrument: p.instrument }] : []));
  const runs = await Promise.allSettled(
    due.map(p =>
      asPerson(p.id, () =>
        asPlayer(p, async () => {
          // Vercel may call twice
          const last = await latestWeeklyReview(1);
          if (last?.source === 'auto' && Date.parse(last.createdAt) >= runStart(now)) return last;
          const timeZone = p.timeZone ?? 'UTC';
          return runWeeklyReview('auto', { today: localDateKey(new Date(now), timeZone), timeZone });
        })
      )
    )
  );
  for (const r of runs) if (r.status === 'rejected') console.error('A weekly review failed:', r.reason);
  const done = runs.filter(r => r.status === 'fulfilled' && r.value).length;
  if (done < due.length) return NextResponse.json({ error: `The coach did ${done} of ${due.length} reviews`, done }, { status: 502 });
  return NextResponse.json({ ok: true, done });
}
