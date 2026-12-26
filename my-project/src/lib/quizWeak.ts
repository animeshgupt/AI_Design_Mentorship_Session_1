// Quiz weak spots go into the next plan by themselves (the owner chose this over being asked): the
// card missed most often, as a few minutes of practice on the horn in Technique. No I/O here.

import type { NotationLine } from '@/lib/notation';
import { routineId } from '@/lib/routine';

export const QUIZ_WEAK_MINUTES = 3;
// Missed at least this often before it becomes practice (the quiz's own "weak spot" line)
export const QUIZ_WEAK_MISSES = 2;

export type WeakSpot = { topic: string; misses: number };

/** The plan card for the most-missed quiz card, or null when nothing's been missed twice. */
export function quizWeakCard(spot: WeakSpot | undefined, notes: NotationLine[] | null = null) {
  if (!spot || spot.misses < QUIZ_WEAK_MISSES) return null;
  const slug = spot.topic
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  return {
    notionId: routineId(`quiz-weak:${slug}`),
    topic: `Quiz weak spot: ${spot.topic}`,
    minutes: QUIZ_WEAK_MINUTES,
    why: `You missed this in the quiz ${spot.misses} times. Play it slowly on the horn and say each note as you go.`,
    isTechnique: true,
    routine: true,
    part: 'technique' as const,
    ...(notes?.length ? { notes } : {}),
  };
}
