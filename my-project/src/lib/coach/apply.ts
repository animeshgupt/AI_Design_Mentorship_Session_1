// How the plan applies the coach's accepted decisions on top of the usual plan (no I/O).
// Each decision changes one thing; "Do it the usual way" on the plan card drops it.

import { writtenNames } from '@/lib/patternCoach';
import { routineId } from '@/lib/routine';
import type { SessionPart } from '@/lib/sessionParts';
import type { Decision } from './decisions';
import type { CoachContext, StepRef } from './tools';

export const COACH_TIMEOUT_MS = 8000;
// When the coach also picks today's items (one pass instead of coach + planner), it gets longer;
// the Today screen shows a loader meanwhile. Past this, the usual planner takes over.
export const PLAN_TIMEOUT_MS = 45000;

/** The coach's answer, or null if it takes longer than `ms`. */
export function withTimeout<T>(p: Promise<T>, ms = COACH_TIMEOUT_MS): Promise<T | null> {
  return new Promise(resolve => {
    const t = setTimeout(() => resolve(null), ms);
    p.then(
      v => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      }
    );
  });
}

export function decided<K extends Decision['kind']>(ds: Decision[], kind: K, goalId?: string): Extract<Decision, { kind: K }> | undefined {
  return ds.find(d => d.kind === kind && (!goalId || d.goalId === goalId)) as Extract<Decision, { kind: K }> | undefined;
}

/** The step a rung decision opens the tune player on (null: the usual next step). */
export function rungStep(d: Extract<Decision, { kind: 'rung' }>, ctx: CoachContext): StepRef | null {
  const t = ctx.tunes[d.goalId];
  if (!t) return null;
  if (d.action === 'repeat' || d.action === 'repeat_slower') return t.recapStep;
  if (d.action === 'step_back') return t.previousStep;
  return null;
}

/** What a rung decision tells the planner about the tune today. */
export function rungText(d: Extract<Decision, { kind: 'rung' }>, ctx: CoachContext): string | null {
  const t = ctx.tunes[d.goalId];
  if (!t) return null;
  if (d.action === 'repeat') return `learning ladder: today repeat ${t.recap} instead of a new step (the coach's call)`;
  if (d.action === 'repeat_slower') return `learning ladder: today repeat ${t.recap}, slower, instead of a new step (the coach's call)`;
  if (d.action === 'step_back') return `learning ladder: today go back to ${t.previous} (the coach's call)`;
  return null;
}

export type DrillItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: true;
  routine: true;
  part: 'technique';
};

export function drillItems(ds: Decision[]): DrillItem[] {
  return ds.flatMap((d, i) =>
    d.kind === 'drill'
      ? [{ notionId: routineId(`drill:${i + 1}`), topic: `Drill: ${d.title}`, minutes: d.minutes, why: d.reason, isTechnique: true as const, routine: true as const, part: 'technique' as const }]
      : []
  );
}

export type DecisionView = { id: string; kind: Decision['kind']; goalId: string; part: SessionPart | null; label: string; reason: string };

/** One line per decision for the plan card: what changed, where, and why. */
export function decisionViews(ds: Decision[], ctx: CoachContext): DecisionView[] {
  const name = (id: string) => ctx.goals.find(g => g.id === id)?.name ?? 'a goal';
  return ds.map(d => {
    const minor = ctx.skills[d.goalId]?.minor ?? false;
    const label =
      d.kind === 'focus'
        ? `Focus today: ${name(d.goalId)}${d.part ? `, ${d.part}` : ''}`
        : d.kind === 'keys'
          ? `New keys today: ${writtenNames(d.keys, minor).join(', ')}`
          : d.kind === 'tempo'
            ? `Start at ${d.bpm} BPM`
            : d.kind === 'rung'
              ? { advance: 'A new step today', repeat: 'Repeat the last step', repeat_slower: 'Repeat the last step, slower', step_back: 'Go back one step' }[d.action]
              : d.kind === 'drill'
                ? `Drill: ${d.title}, ${d.minutes} min`
                : d.kind === 'new_items'
                  ? d.count
                    ? `${d.count} new item${d.count === 1 ? '' : 's'} today`
                    : 'No new items today'
                  : d.kind === 'plan'
                    ? `Today's items picked by the coach (${d.items.length})`
                    : `Look back at ${name(d.goalId)} in ${d.inDays} days`;
    const part: SessionPart | null = d.kind === 'drill' || d.kind === 'new_items' ? 'technique' : d.kind === 'focus' || d.kind === 'review' || d.kind === 'plan' ? null : 'new';
    return { id: d.id, kind: d.kind, goalId: d.goalId, part, label, reason: d.reason };
  });
}
