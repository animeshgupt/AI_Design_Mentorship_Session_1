import { NextRequest, NextResponse } from 'next/server';
import { fetchSegments, setSegmentLearned } from '@/lib/tuneSegments';

// Learned parts of tunes. GET ?tuneId= → { configured, segments }.
// POST { tuneId, startBar, endBar, label?, learned } → { configured }.
export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(await fetchSegments(req.nextUrl.searchParams.get('tuneId') ?? undefined));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load parts' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const b = await req.json();
    const startBar = Number(b.startBar);
    const endBar = Number(b.endBar);
    if (typeof b.tuneId !== 'string' || !Number.isInteger(startBar) || !Number.isInteger(endBar) || endBar < startBar)
      return NextResponse.json({ error: 'Bad part' }, { status: 400 });
    return NextResponse.json(
      await setSegmentLearned({ tuneId: b.tuneId, startBar, endBar, label: b.label }, b.learned !== false)
    );
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save' }, { status: 500 });
  }
}
