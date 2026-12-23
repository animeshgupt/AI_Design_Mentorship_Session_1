import { NextResponse, type NextRequest } from 'next/server';
import { loadCoachContext, preSession } from '@/lib/coach/decisions';
import { userDay } from '@/lib/dates';
import { decisionViews, withTimeout } from '@/lib/coach/apply';
import { withPlayer } from '@/lib/playerServer';

// The coach's pre-session proposals on their own (the plan route runs the same and applies
// them). Body: { skip?: ["kind:goalId", …] }. Nothing is saved here.
export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const { skip = [] } = (await req.json().catch(() => ({}))) as { skip?: string[] };
    const ctx = await loadCoachContext(skip, userDay(req));
    const run = await withTimeout(preSession(ctx));
    if (!run) return NextResponse.json({ proposals: null });
    const views = decisionViews(
      run.proposals.map(p => ({ ...p, id: '', point: 'pre-session' as const, createdAt: '', status: 'applied' as const })),
      ctx
    );
    return NextResponse.json({ proposals: views, summary: run.summary });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
});
