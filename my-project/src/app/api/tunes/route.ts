import { NextResponse } from 'next/server';
import { allTunes } from '@/lib/tunesStore';
import { withPlayer } from '@/lib/playerServer';

// The full tune list: the built-in catalog plus tunes and recordings you added.
export const GET = withPlayer(async () => {
  try {
    return NextResponse.json({ tunes: await allTunes() });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load tunes' }, { status: 500 });
  }
});
