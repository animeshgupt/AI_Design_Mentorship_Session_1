import { NextResponse, type NextRequest } from 'next/server';
import { overrideDecision } from '@/lib/coach/decisions';
import { withPlayer } from '@/lib/playerServer';

// "Do it the usual way": mark the decision overridden. The app then rebuilds the plan with that
// change skipped (?skip=kind:goalId), so that part goes back to the usual rule.
export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const { id } = (await req.json()) as { id?: string };
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
    return NextResponse.json(await overrideDecision(id));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
});
