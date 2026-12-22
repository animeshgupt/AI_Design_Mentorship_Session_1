import { NextRequest, NextResponse } from 'next/server';
import { updatePracticePattern } from '@/lib/notion';
import { isVirtualId } from '@/lib/routine';
import { TUNE_STAGES } from '@/lib/tuneStage';

// UNUSED since 2026-12-22 (the stage is now worked out from the ladder, see stageOf in tuneLadder.ts;
// nothing in the app calls this). Kept until Ani OKs deleting it. Was: a tune item's learning stage (Melody → Backing → Improv), saved in the Practice Log item's
// "Pattern" select: tune items have no pattern ladder, so the field is free for this.
export async function POST(req: NextRequest) {
  try {
    const { itemId, stage } = await req.json();
    if (typeof itemId !== 'string' || !TUNE_STAGES.includes(stage))
      return NextResponse.json({ error: 'Bad stage' }, { status: 400 });
    if (isVirtualId(itemId)) return NextResponse.json({ saved: false }); // starter items have no Notion page
    await updatePracticePattern(itemId, stage);
    return NextResponse.json({ saved: true });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save stage' }, { status: 500 });
  }
}
