import { NextRequest, NextResponse } from 'next/server';
import { fetchSessionLog, insertSessionLog } from '@/lib/sessionLog';
import { fetchItemTunes } from '@/lib/notion';
import { dayItems, dayTunes } from '@/lib/dayTunes';
import { allTunes } from '@/lib/tunesStore';
import { withPlayer } from '@/lib/playerServer';
import { addDays, parseDateKey, userDay } from '@/lib/dates';

export const GET = withPlayer(async (req: NextRequest) => {
  try {
    // A wide window, not the calendar's visible range — computeStreak() needs
    // the full history to avoid truncating a real stretch at the fetch boundary.
    const [{ configured, rows }, itemTunes, tunes] = await Promise.all([fetchSessionLog(3650), fetchItemTunes(), allTunes()]);

    const practicedDates = Array.from(new Set(rows.map(r => r.practiced_at)));

    const recent = rows.slice(0, 8).map(r => ({
      topic: r.topic,
      minutesPracticed: r.minutes_practiced,
      selfRating: r.self_rating,
      practicedAt: r.practiced_at,
    }));

    // Minutes per practice date — feeds the home screen's "This week" widget.
    const dailyMinutes: Record<string, number> = {};
    for (const r of rows) dailyMinutes[r.practiced_at] = (dailyMinutes[r.practiced_at] ?? 0) + r.minutes_practiced;

    // Every row from the most recent practice date — "Last session" widget (recent is capped at 8).
    const lastDate = rows[0]?.practiced_at;
    const lastSession = rows
      .filter(r => r.practiced_at === lastDate)
      .map(r => ({ topic: r.topic, minutesPracticed: r.minutes_practiced, selfRating: r.self_rating, practicedAt: r.practiced_at }));

    return NextResponse.json({
      configured,
      practicedDates,
      recent,
      dailyMinutes,
      lastSession,
      dayTunes: dayTunes(rows, itemTunes, tunes),
      dayItems: dayItems(rows, addDays(userDay(req).today, -31)), // covers the month on screen
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  const {
    items,
    practicedAt,
  }: {
    items: {
      id: string;
      topic: string;
      minutesPracticed: number;
      selfRating: number;
      key?: string;
      pattern?: string;
      notes?: string;
    }[];
    practicedAt?: string;
  } =
    await req.json();

  if (!items?.length) {
    return NextResponse.json({ error: 'No items provided' }, { status: 400 });
  }

  try {
    const { configured } = await insertSessionLog(
      items.map(i => ({
        notionId: i.id,
        topic: i.topic,
        minutesPracticed: i.minutesPracticed,
        selfRating: i.selfRating,
        key: i.key ?? null,
        pattern: i.pattern ?? null,
        notes: i.notes ?? null,
      })),
      parseDateKey(practicedAt) ?? userDay(req).today
    );
    return NextResponse.json({ configured });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
});
