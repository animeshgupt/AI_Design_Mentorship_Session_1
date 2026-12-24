import { NextRequest, NextResponse } from 'next/server';
import { deleteMelody, fetchMelodies, saveMelody } from '@/lib/tuneMelodies';
import type { MelodyNote } from '@/lib/heardMelody';

// The melodies you had written out, per recording and chorus. GET ?youtubeId= → { melodies }.
// PUT { tuneId, youtubeId, startBar, notes } saves one, DELETE { youtubeId, startBar } removes it.

const MAX_NOTES = 2000;

const isRecording = (id: unknown): id is string => typeof id === 'string' && /^[\w-]{1,20}$/.test(id);
const isBar = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
const isNote = (n: MelodyNote | null) =>
  !!n && Number.isFinite(n.at) && Number.isFinite(n.beats) && n.beats > 0 && Number.isInteger(n.midi) && n.midi >= 0 && n.midi <= 127;

const failed = (err: unknown, fallback: string) => NextResponse.json({ error: err instanceof Error ? err.message : fallback }, { status: 500 });

export async function GET(req: NextRequest) {
  const youtubeId = req.nextUrl.searchParams.get('youtubeId');
  if (!isRecording(youtubeId)) return NextResponse.json({ error: 'Bad recording' }, { status: 400 });
  try {
    return NextResponse.json({ melodies: await fetchMelodies(youtubeId) });
  } catch (err) {
    return failed(err, 'Could not load the melodies');
  }
}

export async function PUT(req: NextRequest) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.tuneId !== 'string' || !b.tuneId || !isRecording(b.youtubeId) || !isBar(b.startBar) || !Array.isArray(b.notes) || b.notes.length > MAX_NOTES || !b.notes.every(isNote))
    return NextResponse.json({ error: 'Bad melody' }, { status: 400 });
  try {
    const notes = (b.notes as MelodyNote[]).map(({ at, beats, midi }) => ({ at, beats, midi }));
    await saveMelody({ tuneId: b.tuneId, youtubeId: b.youtubeId, startBar: b.startBar, notes });
    return NextResponse.json({ success: true });
  } catch (err) {
    return failed(err, 'Could not save the melody');
  }
}

export async function DELETE(req: NextRequest) {
  const b = await req.json().catch(() => null);
  if (!isRecording(b?.youtubeId) || !isBar(b?.startBar)) return NextResponse.json({ error: 'Bad melody' }, { status: 400 });
  try {
    await deleteMelody(b.youtubeId, b.startBar);
    return NextResponse.json({ success: true });
  } catch (err) {
    return failed(err, 'Could not delete the melody');
  }
}
