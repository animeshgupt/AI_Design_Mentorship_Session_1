import { NextRequest, NextResponse } from 'next/server';
import { fetchSessionLog, insertSessionLog } from '@/lib/sessionLog';

export async function GET() {
  try {
    // A wide window, not the calendar's visible range — computeStreak() needs
    // the full history to avoid truncating a real stretch at the fetch boundary.
    const { configured, rows } = await fetchSessionLog(3650);

    const practicedDates = Array.from(new Set(rows.map(r => r.practiced_at)));

    const recent = rows.slice(0, 8).map(r => ({
      topic: r.topic,
      minutesPracticed: r.minutes_practiced,
      selfRating: r.self_rating,
      practicedAt: r.practiced_at,
    }));

    return NextResponse.json({ configured, practicedDates, recent });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { items }: { items: { id: string; topic: string; minutesPracticed: number; selfRating: number }[] } =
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
      }))
    );
    return NextResponse.json({ configured });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
