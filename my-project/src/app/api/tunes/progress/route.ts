import { NextRequest, NextResponse } from 'next/server';
import { fetchProgress, setRungDone } from '@/lib/tuneProgress';
import { ladderState, rungOf } from '@/lib/tuneLadder';
import { findTune } from '@/lib/tunesStore';
import { fetchGoals, markGoalDone } from '@/lib/goals';
import { withPlayer } from '@/lib/playerServer';

// The tune learning ladder. GET ?tuneId= → { configured, rows }.
// POST { tuneId, startBar, endBar, rung, done } → { configured, finished }. When the last rung
// is done, the tune's goal moves to Done (it then comes back for spaced reviews).
export const GET = withPlayer(async (req: NextRequest) => {
  try {
    return NextResponse.json(await fetchProgress(req.nextUrl.searchParams.get('tuneId') ?? undefined));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load progress' }, { status: 500 });
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const b = await req.json();
    const startBar = Number(b.startBar);
    const endBar = Number(b.endBar);
    const rung = String(b.rung ?? '');
    if (
      typeof b.tuneId !== 'string' ||
      !Number.isInteger(startBar) ||
      !Number.isInteger(endBar) ||
      endBar < startBar ||
      !(rungOf(rung) || /^review-[1-4]$/.test(rung))
    )
      return NextResponse.json({ error: 'Bad rung' }, { status: 400 });
    const done = b.done !== false;
    const saved = await setRungDone({ tuneId: b.tuneId, startBar, endBar, rung }, done);
    let finished = false;
    if (saved.configured && done) {
      const tune = await findTune(b.tuneId);
      const { rows } = await fetchProgress(b.tuneId);
      if (tune && !ladderState(tune.chordChanges, rows).next) {
        finished = true;
        const { goals } = await fetchGoals().catch(() => ({ goals: [] }));
        const goal = goals.find(g => g.kind === 'tune' && g.tuneId === tune.id && g.status !== 'done');
        if (goal) await markGoalDone(goal.id);
      }
    }
    return NextResponse.json({ ...saved, finished });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save' }, { status: 500 });
  }
});
