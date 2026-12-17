import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';

// Bar timings for an annotated recording (built by scripts/build-timings.mjs).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ youtubeId: string }> }) {
  const { youtubeId } = await params;
  if (!/^[\w-]{11}$/.test(youtubeId)) return NextResponse.json({ error: 'Bad id' }, { status: 400 });
  try {
    const raw = await fs.readFile(path.join(process.cwd(), 'data/tunes/timings', `${youtubeId}.json`), 'utf8');
    return new NextResponse(raw, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' } });
  } catch {
    return NextResponse.json({ error: 'No timings for this recording' }, { status: 404 });
  }
}
