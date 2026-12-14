// Goals: a tune or a skill (a Foundations concept) you're working toward, with an optional
// target date. Up to MAX_ACTIVE are active at once; the rest wait as "next" (Up next), and
// finished ones stay as "done" with the date they were finished. Each session focuses on one
// active goal (see pickFocusGoal). Progress is always derived, never stored.
//
// Practice items belong to a goal through the Practice Log's Tune field: the tune id itself for
// the tune's own item, "for:<tune id>" for items that prepare it, and "for:skill:<concept id>"
// for a skill goal's items (see goalRef).
//
// Before supabase/migrations/20261214_goals_simplify.sql is run, the table only has the old
// columns: goals are read from the old "tune:<id>" rows (as active tune goals) and saving
// reports that the migration is needed.

import { supabase } from './supabase';
import { fetchSessionLog } from './sessionLog';
import { fetchPracticeItemStates } from './practiceItems';
import type { PracticeLogEntry } from './notion';

export const MAX_ACTIVE = 3;

export type GoalKind = 'tune' | 'skill';
export type GoalStatus = 'active' | 'next' | 'done';

export type Goal = {
  id: string;
  kind: GoalKind;
  tuneId: string | null;
  conceptId: string | null;
  label: string; // your wording for a skill goal ("II–V–Is in all 12 keys"); '' for tunes
  status: GoalStatus;
  position: number;
  targetDate: string | null;
  finishedAt: string | null;
  createdAt: string;
};

export type GoalProgress = Goal & {
  // Added by the goals API: "Next: B section · melody", and parts learned / ladder rungs done
  nextStep?: string | null;
  stepsDone?: number;
  stepsTotal?: number;
  itemIds: string[]; // practice items that belong to the goal
  sessionsInWindow: number;
  windowDays: number;
  avgRating: number | null;
  lastPracticed: string | null;
};

const FREQUENCY_WINDOW_DAYS = 14;

/**
 * How a goal's practice items point at it (Practice Log Tune field, after "for:"): the tune id,
 * "skill:<concept id>", or — for a skill made from an item with no Foundations concept —
 * "goal:<goal id>".
 */
export function goalRef(goal: Pick<Goal, 'id' | 'kind' | 'tuneId' | 'conceptId'>): string {
  if (goal.kind === 'tune') return goal.tuneId ?? '';
  return goal.conceptId ? `skill:${goal.conceptId}` : `goal:${goal.id}`;
}

/** The practice items that belong to a goal. */
export function goalItems(goal: Pick<Goal, 'id' | 'kind' | 'tuneId' | 'conceptId'>, log: PracticeLogEntry[]): PracticeLogEntry[] {
  const ref = goalRef(goal);
  return log.filter(e => e.forTune === ref || (goal.kind === 'tune' && e.tune === goal.tuneId));
}

type PgError = { code?: string; message?: string } | null;

function isMissingTableError(error: PgError): boolean {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist/i.test(error.message ?? '') ||
    /could not find the table/i.test(error.message ?? '')
  );
}

function isMissingColumnError(error: PgError): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /column .* does not exist/i.test(error.message ?? '');
}

export class GoalsNotMigratedError extends Error {
  constructor() {
    super('Run the goals update in Supabase first (supabase/migrations/20261214_goals_simplify.sql).');
  }
}

type Row = Record<string, unknown>;

function toGoal(row: Row): Goal | null {
  const topicIds = (row.topic_ids as string[] | null) ?? [];
  const legacyTune = !row.kind && topicIds.length === 1 && topicIds[0].startsWith('tune:') ? topicIds[0].slice(5) : null;
  const kind = (row.kind as GoalKind | null) ?? (legacyTune ? 'tune' : null);
  if (!kind) return null; // an old "group of practice items" goal: no longer shown
  return {
    id: row.id as string,
    kind,
    tuneId: (row.tune_id as string | null) ?? legacyTune,
    conceptId: (row.concept_id as string | null) ?? null,
    label: (row.label as string | null) ?? '',
    status: (row.status as GoalStatus | null) ?? 'active',
    position: (row.position as number | null) ?? 0,
    targetDate: (row.target_date as string | null) ?? null,
    finishedAt: (row.finished_at as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

/** configured: the table exists. migrated: it has the new columns, so goals can be saved. */
export async function fetchGoals(): Promise<{ configured: boolean; migrated: boolean; goals: Goal[] }> {
  // Ordered by created_at only: position doesn't exist until the migration is run
  const { data, error } = await supabase.from('goals').select('*').order('created_at');
  if (error) {
    if (isMissingTableError(error)) return { configured: false, migrated: false, goals: [] };
    throw error;
  }
  const probe = await supabase.from('goals').select('kind').limit(1);
  const migrated = !isMissingColumnError(probe.error);
  const goals = (data ?? []).map(toGoal).filter((g): g is Goal => !!g).sort((a, b) => a.position - b.position);
  return { configured: true, migrated, goals };
}

async function requireMigrated(): Promise<Goal[]> {
  const { configured, migrated, goals } = await fetchGoals();
  if (!configured || !migrated) throw new GoalsNotMigratedError();
  return goals;
}

/** Adds a goal: active if fewer than MAX_ACTIVE are, else next in line. Returns the existing one if it's already a goal. */
export async function addGoal(input: {
  kind: GoalKind;
  tuneId?: string | null;
  conceptId?: string | null;
  label?: string;
  targetDate?: string | null;
}): Promise<Goal> {
  const goals = await requireMigrated();
  // Already a goal: the same tune, or the same Foundations skill (skills without a concept,
  // made from a practice item, are always new)
  const same = goals.find(
    g =>
      g.status !== 'done' &&
      g.kind === input.kind &&
      (input.kind === 'tune' ? g.tuneId === input.tuneId : !!input.conceptId && g.conceptId === input.conceptId)
  );
  if (same) return same;
  const active = goals.filter(g => g.status === 'active').length;
  const { data, error } = await supabase
    .from('goals')
    .insert({
      title: '',
      topic_ids: [],
      kind: input.kind,
      tune_id: input.kind === 'tune' ? input.tuneId : null,
      concept_id: input.kind === 'skill' ? input.conceptId : null,
      label: input.label ?? '',
      status: active < MAX_ACTIVE ? 'active' : 'next',
      position: Math.max(0, ...goals.map(g => g.position)) + 1,
      target_date: input.targetDate ?? null,
    })
    .select()
    .single();
  if (error) throw error;
  return toGoal(data)!;
}

export async function updateGoal(id: string, patch: { targetDate?: string | null; label?: string }): Promise<void> {
  await requireMigrated();
  const update: Record<string, unknown> = {};
  if (patch.targetDate !== undefined) update.target_date = patch.targetDate;
  if (patch.label !== undefined) update.label = patch.label;
  const { error } = await supabase.from('goals').update(update).eq('id', id);
  if (error) throw error;
}

/** Fills free active slots from Up next, in order. */
async function promoteNext(): Promise<void> {
  const goals = await requireMigrated();
  const free = MAX_ACTIVE - goals.filter(g => g.status === 'active').length;
  const waiting = goals.filter(g => g.status === 'next').slice(0, Math.max(0, free));
  for (const g of waiting) {
    const { error } = await supabase.from('goals').update({ status: 'active' }).eq('id', g.id);
    if (error) throw error;
  }
}

export async function markGoalDone(id: string): Promise<void> {
  await requireMigrated();
  const { error } = await supabase.from('goals').update({ status: 'done', finished_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
  await promoteNext();
}

/** Moves an Up next goal to active (if there's room) or an active one back to Up next. */
export async function setGoalStatus(id: string, status: 'active' | 'next', opts: { promote?: boolean } = {}): Promise<void> {
  const goals = await requireMigrated();
  if (status === 'active' && goals.filter(g => g.status === 'active' && g.id !== id).length >= MAX_ACTIVE) {
    throw new Error(`You already have ${MAX_ACTIVE} active goals. Mark one done or move it to Up next first.`);
  }
  const { error } = await supabase.from('goals').update({ status, finished_at: null }).eq('id', id);
  if (error) throw error;
  if (status === 'next' && opts.promote !== false) await promoteNext();
}

export async function deleteGoal(id: string): Promise<void> {
  await requireMigrated();
  const { error } = await supabase.from('goals').delete().eq('id', id);
  if (error) throw error;
  await promoteNext();
}

// Progress is always derived: sessions in a rolling window across the goal's items, their
// average current rating, and when any of them was last practiced (for rotating the focus).
export async function computeGoalProgress(goals: Goal[], log: PracticeLogEntry[]): Promise<GoalProgress[]> {
  const [{ rows: sessionRows }, states, { rows: yearRows }] = await Promise.all([
    fetchSessionLog(FREQUENCY_WINDOW_DAYS),
    fetchPracticeItemStates(),
    fetchSessionLog(365),
  ]);

  return goals.map(goal => {
    const itemIds = goalItems(goal, log).map(e => e.id);
    const ids = new Set(itemIds);
    const sessionsInWindow = new Set(sessionRows.filter(r => ids.has(r.notion_id)).map(r => r.practiced_at)).size;
    const ratings = itemIds.map(id => states[id]?.lastRating).filter((r): r is number => typeof r === 'number' && r > 0);
    const avgRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
    const lastPracticed = yearRows.find(r => ids.has(r.notion_id))?.practiced_at ?? null; // rows are newest first
    return { ...goal, itemIds, sessionsInWindow, windowDays: FREQUENCY_WINDOW_DAYS, avgRating, lastPracticed };
  });
}

// Which slot each session focuses on, by priority: slot 1 gets about half the sessions
const ROTATION = [0, 1, 0, 2];

/** How many days you've logged a session before today: drives the rotation, steady all day. */
export async function sessionsBeforeToday(today: string): Promise<number> {
  const { rows } = await fetchSessionLog(365);
  return new Set(rows.map(r => r.practiced_at).filter(d => d < today)).size;
}

/**
 * Today's focus among the active goals (slots, in priority order): one due within 14 days
 * (soonest first) overrides; otherwise slots take turns 1, 2, 1, 3, counting sessions so far.
 */
export function pickFocusGoal(goals: GoalProgress[], today: string, sessionsSoFar = 0): GoalProgress | null {
  const slots = goals.filter(g => g.status === 'active').sort((a, b) => a.position - b.position);
  if (!slots.length) return null;
  const soon = new Date(today);
  soon.setDate(soon.getDate() + 14);
  const soonKey = soon.toISOString().slice(0, 10);
  const due = slots.filter(g => g.targetDate && g.targetDate <= soonKey).sort((a, b) => a.targetDate!.localeCompare(b.targetDate!));
  if (due.length) return due[0];
  const turns = ROTATION.filter(i => i < slots.length);
  return slots[turns[sessionsSoFar % turns.length]];
}

/** Sets the order of goals (priority): position follows the list. */
export async function reorderGoals(ids: string[]): Promise<void> {
  await requireMigrated();
  for (const [i, id] of ids.entries()) {
    const { error } = await supabase.from('goals').update({ position: i }).eq('id', id);
    if (error) throw error;
  }
}

/** Puts a waiting (or finished) goal into an active slot in place of another, which goes to Up next. */
export async function swapIntoSlot(id: string, replaceId: string): Promise<void> {
  const goals = await requireMigrated();
  const incoming = goals.find(g => g.id === id);
  const outgoing = goals.find(g => g.id === replaceId);
  if (!incoming || !outgoing) throw new Error('Unknown goal');
  const a = await supabase.from('goals').update({ status: 'next', position: incoming.position }).eq('id', replaceId);
  if (a.error) throw a.error;
  const b = await supabase.from('goals').update({ status: 'active', finished_at: null, position: outgoing.position }).eq('id', id);
  if (b.error) throw b.error;
}
