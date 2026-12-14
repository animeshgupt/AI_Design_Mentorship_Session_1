import { NextRequest, NextResponse } from 'next/server';
import {
  computeGoalProgress,
  deleteGoal,
  fetchGoals,
  GoalsNotMigratedError,
  markGoalDone,
  setGoalStatus,
  updateGoal,
  reorderGoals,
  swapIntoSlot,
} from '@/lib/goals';
import { addPrepItems, moveItemToGoal, setGoal } from '@/lib/goalActions';
import { goalItems, pickFocusGoal, sessionsBeforeToday, type GoalProgress } from '@/lib/goals';
import { fetchProgress } from '@/lib/tuneProgress';
import { ladderState, stepText } from '@/lib/tuneLadder';
import { findTune } from '@/lib/tunesStore';
import { getConcept, getPattern, ladderFor } from '@/lib/library';
import { currentPattern } from '@/lib/progression';
import type { PracticeLogEntry } from '@/lib/notion';

// The next step for a goal, in a few words — the tune's next rung and part on the learning
// ladder, or the skill's current pattern — and how far along it is: ladder steps done.
type Step = { nextStep: string | null; stepsDone: number; stepsTotal: number };

async function nextSteps(goals: GoalProgress[], log: PracticeLogEntry[]): Promise<Record<string, Step>> {
  const { rows } = await fetchProgress().catch(() => ({ rows: [] }));
  const out: Record<string, Step> = {};
  for (const g of goals) {
    if (g.status === 'done') continue;
    if (g.kind === 'tune' && g.tuneId) {
      const tune = await findTune(g.tuneId);
      if (!tune) continue;
      if (!tune.chordChanges.length) {
        out[g.id] = { nextStep: 'Next: add the chords', stepsDone: 0, stepsTotal: 0 };
        continue;
      }
      const state = ladderState(tune.chordChanges, rows.filter(r => r.tuneId === tune.id));
      out[g.id] = {
        nextStep: state.next ? `Next: ${stepText(state.next)}` : 'Every rung done: reviews next',
        stepsDone: state.done,
        stepsTotal: state.total,
      };
    } else {
      const item = goalItems(g, log)[0];
      const current = item ? currentPattern(item) : null;
      const concept = g.conceptId ? getConcept(g.conceptId) : undefined;
      const ladder = concept ? ladderFor(concept.type) : [];
      const name = getPattern(current ?? undefined)?.name;
      out[g.id] = {
        nextStep: name ? `Next: ${name}` : null,
        stepsDone: Math.max(0, ladder.indexOf(current ?? '')),
        stepsTotal: ladder.length,
      };
    }
  }
  return out;
}
import { fetchPracticeLog } from '@/lib/notion';

// Goals: GET all (with derived progress, and focusId: the one today's session is built around);
// POST { tuneId, items? } or { conceptId, label? } (+ targetDate?, replaceId?, fromItemId? to make
// an existing practice item the goal's first item) to start one;
// PATCH { id, targetDate?, label?, addItems?, moveItem?, action?: 'done' | 'activate' | 'later' }; DELETE { id }.
// 409 with needsMigration when the goals table hasn't had the 20261214 update yet.

function fail(err: unknown) {
  if (err instanceof GoalsNotMigratedError) {
    return NextResponse.json({ error: err.message, needsMigration: true }, { status: 409 });
  }
  return NextResponse.json({ error: (err as Error).message }, { status: 500 });
}

export async function GET() {
  try {
    const { configured, migrated, goals } = await fetchGoals();
    if (!configured) return NextResponse.json({ configured: false, migrated: false, goals: [] });
    const log = await fetchPracticeLog();
    const withProgress = await computeGoalProgress(goals, log);
    const todayKey = new Date().toISOString().slice(0, 10);
    const focus = pickFocusGoal(withProgress, todayKey, await sessionsBeforeToday(todayKey).catch(() => 0));
    const steps = await nextSteps(withProgress, log);
    return NextResponse.json({
      configured,
      migrated,
      goals: withProgress.map(g => ({ ...g, ...(steps[g.id] ?? { nextStep: null, stepsDone: 0, stepsTotal: 0 }) })),
      focusId: focus?.id ?? null,
    });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest) {
  const body: {
    tuneId?: string;
    conceptId?: string;
    label?: string;
    targetDate?: string | null;
    items?: string[];
    replaceId?: string;
    fromItemId?: string;
  } = await req.json();
  if (!body.tuneId && !body.conceptId && !body.fromItemId) {
    return NextResponse.json({ error: 'Pick a tune, a skill or a practice item' }, { status: 400 });
  }
  try {
    return NextResponse.json(await setGoal(body));
  } catch (err) {
    return fail(err);
  }
}

export async function PATCH(req: NextRequest) {
  const { id, targetDate, label, action, addItems, moveItem, order, replaceId }: {
    id?: string;
    order?: string[]; // priority: every goal's id, in order (no id needed)
    replaceId?: string; // with action 'activate': the active goal it takes the slot of
    targetDate?: string | null;
    label?: string;
    action?: 'done' | 'activate' | 'later';
    addItems?: string[]; // tune goals: more of the coach's suggestions to add
    moveItem?: string; // "Add to goal…": a practice item id to move under this goal
  } = await req.json();
  if (order) {
    try {
      await reorderGoals(order);
      return NextResponse.json({ success: true });
    } catch (err) {
      return fail(err);
    }
  }
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  try {
    if (action === 'activate' && replaceId) await swapIntoSlot(id, replaceId);
    else if (action === 'done') await markGoalDone(id);
    else if (action === 'activate') await setGoalStatus(id, 'active');
    else if (action === 'later') await setGoalStatus(id, 'next');
    if (targetDate !== undefined || label !== undefined) await updateGoal(id, { targetDate, label });
    if (moveItem) await moveItemToGoal(id, moveItem);
    if (addItems?.length) {
      const goal = (await fetchGoals()).goals.find(g => g.id === id);
      if (goal?.tuneId) await addPrepItems(goal.tuneId, addItems);
    }
    return NextResponse.json({ success: true });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(req: NextRequest) {
  const { id }: { id?: string } = await req.json();
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  try {
    await deleteGoal(id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return fail(err);
  }
}
