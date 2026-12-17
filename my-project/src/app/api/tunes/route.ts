import { NextResponse } from 'next/server';
import { allTunes } from '@/lib/tunesStore';

// The full tune list: the built-in catalog plus tunes and recordings you added.
export async function GET() {
  try {
    return NextResponse.json({ tunes: await allTunes() });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load tunes' }, { status: 500 });
  }
}
