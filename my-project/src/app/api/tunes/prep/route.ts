import { NextRequest, NextResponse } from 'next/server';
import { prepFor } from '@/lib/goalActions';
import { withPlayer } from '@/lib/playerServer';

// The coach's suggested practice items for a tune (src/lib/tunePrep.ts) and which of them are
// already in the Practice Log. Adding them goes through the goal sheet (/api/goals).

export const GET = withPlayer(async (req: NextRequest) => {
  try {
    const tuneId = req.nextUrl.searchParams.get('tuneId');
    const data = tuneId ? await prepFor(tuneId) : null;
    if (!data) return NextResponse.json({ error: 'Unknown tune' }, { status: 404 });
    return NextResponse.json({ suggestions: data.all, existing: data.existing, melody: data.melody });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
});
