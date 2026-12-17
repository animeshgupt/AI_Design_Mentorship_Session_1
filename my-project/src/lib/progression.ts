// Pattern progression: each concept item climbs its type's pattern ladder (library.json
// "ladders", simplest → most complex) one rung at a time. Pure functions — no I/O — so the
// rules can be checked on their own.

import { getConcept, ladderFor } from './library';

export type ProgressionItem = {
  concepts: string[]; // library concept ids
  pattern: string; // the item's current pattern id ('' if none set yet)
  source: string; // "Teacher" items keep the teacher's pattern and never advance
  tune?: string; // tune items are repertoire: no pattern ladder (their concepts are context only)
};

// One logged session of this item, newest first.
export type PatternRow = { pattern?: string | null; self_rating: number };

// How many recent sessions on the current pattern, each rated 4+, it takes to move up.
export const SOLID_SESSIONS = 3;
export const SOLID_RATING = 4;

/** The ladder for the item's first concept that has one (e.g. the scale ladder). */
export function ladderOf(item: ProgressionItem): string[] {
  for (const id of item.concepts ?? []) {
    const concept = getConcept(id);
    const ladder = concept ? ladderFor(concept.type) : [];
    if (ladder.length) return ladder;
  }
  return [];
}

/** Today's pattern: the item's own pattern if set, else the first rung. Null without concepts. */
export function currentPattern(item: ProgressionItem): string | null {
  if (!item.concepts?.length || item.tune) return null;
  return item.pattern || ladderOf(item)[0] || null;
}

/** Where a pattern sits on the item's ladder, 1-based — null when it isn't on it (e.g. a teacher's pick). */
export function patternStep(item: ProgressionItem, patternId: string): { step: number; of: number } | null {
  const ladder = ladderOf(item);
  const i = ladder.indexOf(patternId);
  return i === -1 ? null : { step: i + 1, of: ladder.length };
}

/**
 * The next rung, once the current pattern is solid: the item's last SOLID_SESSIONS logged
 * sessions (newest first) all used the current pattern and were each rated SOLID_RATING+.
 * Null when it shouldn't move: teacher items, no concepts, not solid yet, a pattern that
 * isn't on the ladder, or already at the top.
 */
export function nextPattern(item: ProgressionItem, rows: PatternRow[]): string | null {
  if (item.source === 'Teacher' || !item.concepts?.length || item.tune) return null;
  const current = currentPattern(item);
  if (!current) return null;

  const recent = rows.slice(0, SOLID_SESSIONS);
  if (recent.length < SOLID_SESSIONS) return null;
  if (!recent.every(r => r.pattern === current && r.self_rating >= SOLID_RATING)) return null;

  const ladder = ladderOf(item);
  const i = ladder.indexOf(current);
  if (i === -1) return null;
  return ladder[i + 1] ?? null;
}

/**
 * With the pattern coach: the next rung once every key of the current pattern has reached its
 * target tempo (learnedKeys = keys at target, of KEYS_TOTAL). Same exceptions as nextPattern:
 * teacher items, tune items, no concepts, off the ladder, already at the top.
 */
export function nextPatternByKeys(item: ProgressionItem, learnedKeys: number, totalKeys = 12): string | null {
  if (item.source === 'Teacher' || !item.concepts?.length || item.tune) return null;
  const current = currentPattern(item);
  if (!current || learnedKeys < totalKeys) return null;
  const ladder = ladderOf(item);
  const i = ladder.indexOf(current);
  if (i === -1) return null;
  return ladder[i + 1] ?? null;
}
