// The four parts of a session: warm-up, technique, new material, fun (no cool-down).
// Worked out from the brief's items (no server change): the routine warm-up opens, the
// "fun ending" (or a tune's spaced review in that slot) closes, technique items are technique,
// and the rest (the goal tune or skill, repertoire) is new material. Client-safe.

import { isRoutineId, routineId } from '@/lib/routine';

export type SessionPart = 'warmup' | 'technique' | 'new' | 'fun';

export const PART_LABEL: Record<SessionPart, string> = {
  warmup: 'Warm-up',
  technique: 'Technique',
  new: 'New',
  fun: 'Fun',
};

export const PART_ORDER: SessionPart[] = ['warmup', 'technique', 'new', 'fun'];

/** One colour per part (the theme's chart colours), shared by the time bar and the plan cards. */
export const partColor = (part: SessionPart) => `var(--chart-${PART_ORDER.indexOf(part) + 1})`;

type PartItem = { notionId: string; topic: string; isTechnique: boolean; part?: SessionPart };

/** The part the brief set (code-built sessions say it outright), else worked out as below. */
export function partOf(item: PartItem): SessionPart {
  if (item.part && PART_ORDER.includes(item.part)) return item.part;
  if (item.notionId === routineId('fun-ending') || /^(fun ending|review:)/i.test(item.topic)) return 'fun';
  if (isRoutineId(item.notionId)) return 'warmup';
  if (item.isTechnique) return 'technique';
  return 'new';
}

/** Consecutive runs of items in the same part, in session order (for grouped headings). */
export function groupByPart<T extends PartItem>(items: T[]): { part: SessionPart; items: { item: T; index: number }[] }[] {
  const groups: { part: SessionPart; items: { item: T; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const part = partOf(item);
    const last = groups.at(-1);
    if (last && last.part === part) last.items.push({ item, index });
    else groups.push({ part, items: [{ item, index }] });
  });
  return groups;
}
