import { NextResponse, type NextRequest } from 'next/server';
import { afterRung, loadCoachContext, proposalOf, saveDecisions } from '@/lib/coach/decisions';
import { decisionViews, rungStep, withTimeout } from '@/lib/coach/apply';
import { userDay } from '@/lib/dates';
import type { Proposal } from '@/lib/coach/tools';
import { withPlayer } from '@/lib/playerServer';

// After a low rating or a finished step: at most one suggestion for the rest of today.
// Body: { goalId | itemId | tuneId, rating, notes? } → { suggestion: { label, reason, proposal, step? } | null }.
// Accepting it: { accept: decision } saves it as applied.
export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const body = await req.json();
    if (body.accept) {
      const [saved] = await saveDecisions('after-rung', [body.accept as Proposal]);
      return NextResponse.json({ saved });
    }
    const { rating, notes, itemId, tuneId } = body as { goalId?: string; rating?: number; notes?: string; itemId?: string; tuneId?: string };
    if (typeof rating !== 'number') return NextResponse.json({ error: 'rating is required' }, { status: 400 });
    const ctx = await loadCoachContext([], userDay(req));
    // The player knows its item or tune; find the active goal it belongs to
    const goalId =
      body.goalId ??
      Object.entries(ctx.skills).find(([, s]) => s.itemId === itemId)?.[0] ??
      ctx.goals.find(g => tuneId && g.tuneId === tuneId)?.id;
    if (!goalId || ctx.goals.find(g => g.id === goalId)?.status !== 'active') return NextResponse.json({ suggestion: null });
    const run = await withTimeout(afterRung(ctx, { goalId, rating, notes }));
    if (!run?.decision) return NextResponse.json({ suggestion: null });
    const [view] = decisionViews([run.decision], ctx);
    const proposal = proposalOf(run.decision);
    const step = run.decision.kind === 'rung' ? rungStep(run.decision, ctx) : null;
    return NextResponse.json({ suggestion: { ...view, proposal, step } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
});
