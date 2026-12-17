import { NextResponse, type NextRequest } from 'next/server';
import { loadCoachContext, proposalOf, saveDecisions, weekly } from '@/lib/coach/decisions';
import { decisionViews } from '@/lib/coach/apply';
import type { Proposal } from '@/lib/coach/tools';

// Weekly review, on demand from the coach panel.
//   {}                → { proposals: [{ id, label, reason, proposal }], summary } (nothing saved)
//   { apply: proposal } → saved as an applied decision; the coach reads it before later sessions
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body.apply) {
      const [saved] = await saveDecisions('weekly', [body.apply as Proposal]);
      return NextResponse.json({ saved });
    }
    const ctx = await loadCoachContext();
    const run = await weekly(ctx);
    if (!run) return NextResponse.json({ error: "The coach couldn't do a review just now. Try again in a minute." }, { status: 502 });
    const views = decisionViews(run.proposals, ctx);
    return NextResponse.json({
      summary: run.summary,
      proposals: run.proposals.map((d, i) => ({ ...views[i], proposal: proposalOf(d) })),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
