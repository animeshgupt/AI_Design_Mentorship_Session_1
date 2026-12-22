import { NextRequest, NextResponse } from 'next/server';
import { fetchPatternProgress, savePatternKey } from '@/lib/patternProgress';
import { getConcept, getPattern, ladderFor } from '@/lib/library';
import { fetchGoals, goalItems, markGoalDone } from '@/lib/goals';
import { fetchPracticeLog } from '@/lib/notion';
import { ASSIGNMENT_PATTERN } from '@/lib/assignments';
import { KEYS_TOTAL } from '@/lib/patternCoach';
import { withPlayer } from '@/lib/playerServer';

/**
 * A key just reached its target: if that finishes a skill goal (its finish pattern now learned in
 * all 12 keys), mark the goal done (the next Up next goal moves up) and suggest the next pattern
 * as a new goal, without adding it.
 */
async function finishGoal(itemId: string, pattern: string) {
  const { goals, migrated } = await fetchGoals();
  const candidates = goals.filter(g => migrated && g.kind === 'skill' && g.status !== 'done' && g.finishPattern === pattern);
  if (!candidates.length) return null;
  const { rows } = await fetchPatternProgress(itemId);
  if (rows.filter(r => r.pattern === pattern && r.reachedTarget).length < KEYS_TOTAL) return null;
  const log = await fetchPracticeLog();
  const goal = candidates.find(g => goalItems(g, log).some(e => e.id === itemId));
  if (!goal) return null;
  await markGoalDone(goal.id);
  const concept = goal.conceptId ? getConcept(goal.conceptId) : undefined;
  const ladder = concept ? ladderFor(concept.type) : [];
  const next = ladder[ladder.indexOf(pattern) + 1];
  return {
    goalId: goal.id,
    label: goal.label || concept?.name || 'Your goal',
    next: concept && next ? { conceptId: concept.id, pattern: next, patternName: getPattern(next)?.name ?? next, conceptName: concept.name } : null,
  };
}

// The pattern coach's progress. GET ?itemId= → { configured, rows }.
// Teacher's work keeps its keys here too, with pattern "assignment".
// POST { itemId, pattern, writtenKey, bestBpm, reachedTarget } → { configured, finished? }:
// finished when that key completes a skill goal that ends at this pattern.
export const GET = withPlayer(async (req: NextRequest) => {
  try {
    return NextResponse.json(await fetchPatternProgress(req.nextUrl.searchParams.get('itemId') ?? undefined));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not load progress' }, { status: 500 });
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const b = await req.json();
    const bestBpm = Number(b.bestBpm);
    if (
      typeof b.itemId !== 'string' ||
      !b.itemId ||
      !(getPattern(b.pattern) || b.pattern === ASSIGNMENT_PATTERN) ||
      typeof b.writtenKey !== 'string' ||
      !/^[A-G](#|b)?$/.test(b.writtenKey) ||
      !Number.isFinite(bestBpm) ||
      bestBpm < 20 ||
      bestBpm > 400
    )
      return NextResponse.json({ error: 'Bad pattern progress' }, { status: 400 });
    const saved = await savePatternKey({ itemId: b.itemId, pattern: b.pattern, writtenKey: b.writtenKey, bestBpm, reachedTarget: !!b.reachedTarget });
    const finished = saved.configured && b.reachedTarget ? await finishGoal(b.itemId, b.pattern) : null;
    return NextResponse.json({ ...saved, finished });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not save' }, { status: 500 });
  }
});
