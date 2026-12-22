import { NextRequest, NextResponse } from 'next/server';
import { fetchReadingRuns, saveReadingRun } from '@/lib/readingStore';
import { readingRecord } from '@/lib/reading';
import { parseDateKey, userDay } from '@/lib/dates';
import { withPlayer } from '@/lib/playerServer';

// Reading speed.
//   GET                                              → { configured, last, best }
//   POST { today, notes, correct, medianMs, mode }   → saves a finished run, returns { saved, last, best }

export const GET = withPlayer(async () => {
  try {
    const { configured, runs } = await fetchReadingRuns();
    return NextResponse.json({ configured, ...readingRecord(runs) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load reading runs' }, { status: 500 });
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  const body: { today?: string; notes?: unknown; correct?: unknown; medianMs?: unknown; mode?: unknown } = await req.json().catch(() => ({}));
  const int = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : null);
  const notes = int(body.notes, 200);
  const correct = int(body.correct, 200);
  if (!notes || correct == null || correct > notes) return NextResponse.json({ error: 'notes and correct are required' }, { status: 400 });
  try {
    // Before saving, so "last" in the answer is the run before this one
    const before = await fetchReadingRuns();
    const saved = await saveReadingRun({
      day: parseDateKey(body.today) ?? userDay(req).today,
      notes,
      correct,
      median_ms: int(body.medianMs, 60_000),
      mode: body.mode === 'mic' ? 'mic' : 'tap',
    });
    return NextResponse.json({ saved, ...readingRecord(before.runs) });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save the run' }, { status: 500 });
  }
});
