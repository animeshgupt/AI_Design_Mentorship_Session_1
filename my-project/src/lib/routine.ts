// The system-owned part of every session (data/routine.json): today, a 5-minute warm-up
// that opens every session. Routine items are not Notion practice items — they have no
// Notion page, no rating history in practice_items, and are logged to session_log only,
// under the id "routine:<exercise id>". Client-safe: no server imports.

import raw from '../../data/routine.json';
import { writtenNote, type NotationLine, type NoteValue } from './notation';
import type { PracticeLogEntry } from './notion';

/** `lines`: what to play, as written on either horn, within low Bb to high F. No `value` means quarter notes. */
export type RoutineExercise = { id: string; name: string; description: string; lines: { value?: NoteValue; notes: string }[] };

export type Routine = { warmup: { minutes: number; pool: RoutineExercise[] } };

export const routine = raw as Routine;

const PREFIX = 'routine:';

export const routineId = (exerciseId: string) => `${PREFIX}${exerciseId}`;

/** True for session items that come from the routine, not from the Notion inventory. */
export const isRoutineId = (id: string | undefined) => !!id?.startsWith(PREFIX);

const PER_BAR = { w: 1, '8': 8, '16': 16 };

/** A warm-up's notes. Looked up by id, so a plan made earlier has them too. */
export function warmupLines(id: string): NotationLine[] | null {
  const exercise = routine.warmup.pool.find(ex => routineId(ex.id) === id);
  if (!exercise) return null;
  return exercise.lines.map(({ value, notes }) => ({ notes: notes.split(' ').map(writtenNote), barEvery: value ? PER_BAR[value] : 4, value }));
}

/**
 * True for any session item with no Notion page: the warm-up ("routine:") and the starter
 * items used while the Practice Log is empty ("starter:", see starter.ts). Notion ids never
 * contain these prefixes.
 */
export const isVirtualId = (id: string | undefined) => isRoutineId(id) || !!id?.startsWith('starter:');

/**
 * Warm-up rotation: the pool exercise least recently logged. Never logged counts as oldest;
 * ties go to pool order. `lastLogged` maps session_log notion_id → latest practiced_at.
 */
export function pickWarmup(lastLogged: Record<string, string>): RoutineExercise {
  const pool = routine.warmup.pool;
  let best = pool[0];
  let bestDate = lastLogged[routineId(best.id)] ?? '';
  for (const ex of pool.slice(1)) {
    const date = lastLogged[routineId(ex.id)] ?? '';
    if (date < bestDate) {
      best = ex;
      bestDate = date;
    }
  }
  return best;
}

/**
 * A stand-in practice-log entry for a routine item, so the post-session form can show and
 * log it like any other item. Never sent to Notion (log-session skips routine ids).
 */
export function routineLogEntry(id: string, topic: string): PracticeLogEntry {
  return {
    id,
    topic,
    timesPracticed: 0,
    totalMinutes: 0,
    lastPracticed: '',
    selfRating: 0,
    notes: '',
    sheetMusicUrl: '',
    timeSignature: '',
    subdivision: '',
    tempoBpm: null,
    concepts: [],
    pattern: '',
    source: '',
    tune: '',
    forTune: '',
  };
}
