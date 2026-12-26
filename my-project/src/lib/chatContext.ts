// What the Coach chat is told besides the plan and the practice log: the card on screen, your
// goals, the quiz's weak spots and the weekly review.

import type { AssignmentCard } from '@/lib/assignments';
import { keyLabel } from '@/lib/assignments';
import type { GoalProgress } from '@/lib/goals';
import { horn } from '@/lib/player';
import { rungOf } from '@/lib/tuneLadder';
import { noteName, shownTitle } from '@/lib/notation';
import { findLick, lickChord, lickSheet, type LickCard } from '@/lib/licks';

type OnScreen = {
  topic: string;
  minutes: number;
  why: string;
  variation?: string;
  tuneStep?: { rung: string; part: { startBar: number; endBar: number } | null };
  assignment?: AssignmentCard;
  lick?: LickCard;
};

/** A lick's notes in its first key today; the other keys are the same shape. */
function lickText({ id, keys }: LickCard): string {
  const lick = findLick(id);
  if (!lick) return '';
  const sheet = lickSheet(lick, keys[0]);
  const notes = [...(sheet.pickup ? [sheet.pickup] : []), ...sheet.bars].flatMap(b => b.notes).flatMap(n => (n.note ? [noteName(n.note)] : []));
  return `Notes on ${lickChord(lick, keys[0]).name}: ${notes.join(' ')}. Today's keys: ${keys.map(k => lickChord(lick, k).name).join(', ')}.`;
}

/** The card on screen during a session, in words. Keys are written for the player's horn. */
export function cardText(item: OnScreen, at: { index: number; of: number; seconds: number; concertKey?: string }): string {
  const step = item.tuneStep;
  const bars = step?.part?.startBar ? `, bars ${step.part.startBar} to ${step.part.endBar}` : '';
  return [
    `Item ${at.index + 1} of ${at.of}: "${shownTitle(item.topic)}", ${item.minutes} min planned, ${Math.floor(at.seconds / 60)} min in.`,
    at.concertKey && `Key on screen: ${keyLabel(at.concertKey)} (written for ${horn().short}).`,
    step && `Step: ${rungOf(step.rung)?.name ?? step.rung}${bars}.`,
    item.assignment?.formula && `Notes: ${item.assignment.formula}.`,
    item.assignment?.howTo.length && `Steps for each key: ${item.assignment.howTo.join('; ')}.`,
    item.lick && lickText(item.lick),
    item.variation && `Try: ${item.variation}`,
    `Why it's in the plan: ${item.why}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export type ChatGoal = Pick<GoalProgress, 'kind' | 'tuneId' | 'conceptId' | 'label' | 'status' | 'targetDate' | 'nextStep' | 'progressText' | 'stepsDone' | 'stepsTotal'>;

export function goalsText(goals: ChatGoal[], title: (g: ChatGoal) => string): string {
  return goals
    .filter(g => g.status !== 'done')
    .map(g => {
      const progress = g.progressText || (g.stepsTotal ? `${g.stepsDone ?? 0} of ${g.stepsTotal} steps done` : '');
      const facts = [g.status === 'active' ? 'active' : 'up next', progress, g.nextStep, g.targetDate && `target ${g.targetDate}`];
      return `- ${title(g)}: ${facts.filter(Boolean).join('; ')}`;
    })
    .join('\n');
}

export function quizText(weak: { topic: string; misses: number }[]): string {
  return weak.map(w => `- ${w.topic}: missed ${w.misses} times`).join('\n');
}

export function reviewText(r: { createdAt: string; summary: string; proposals: { label: string; reason: string }[] } | null): string {
  if (!r) return '';
  return [`From ${r.createdAt.slice(0, 10)}: ${r.summary}`, ...r.proposals.map(p => `- Suggested: ${p.label}. ${p.reason}`)].join('\n');
}
