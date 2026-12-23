// The adaptive coach's three decision points (server-only), and where its decisions are kept.
// - preSession: before the plan is built. Accepted proposals are applied on top of the usual plan.
// - afterRung: after a low rating or a finished step. At most one change for the rest of today.
// - weekly: by itself before the lesson. A list of suggestions to apply or skip.
// Decisions are saved in coach_decisions when that table exists; without it the coach still works.

import { shownTitle } from '@/lib/notation';
import { supabase } from '@/lib/supabase';
import { fetchPracticeLog, type PracticeLogEntry } from '@/lib/notion';
import { fetchGoals, goalItems, type Goal } from '@/lib/goals';
import { fetchSessionLog, type SessionLogRow } from '@/lib/sessionLog';
import { fetchPatternProgress } from '@/lib/patternProgress';
import { fetchProgress } from '@/lib/tuneProgress';
import { currentPattern } from '@/lib/progression';
import { userDay, type UserDay } from '@/lib/dates';
import { player } from '@/lib/player';
import { isMinor, patternLine, patternSession, patternTarget, recapDays, type PatternKeyRow } from '@/lib/patternCoach';
import { getConcept, getPattern } from '@/lib/library';
import { findTune } from '@/lib/tunesStore';
import { ladderState, progressKey, rungOf, stepKey, stepText, type ProgressRow } from '@/lib/tuneLadder';
import { runCoach } from './agent';
import { quizWeakSpots } from '@/lib/quizStore';
import type { CoachContext, CoachGoal, Proposal, SkillLadder, TuneLadder } from './tools';
import { waitingNewItems } from '@/lib/newItems';

export type DecisionPoint = 'pre-session' | 'after-rung' | 'weekly';
export type Decision = Proposal & { id: string; point: DecisionPoint; createdAt: string; status: 'applied' | 'overridden' };

// ─── Context ──────────────────────────────────────────────────────────────────

/** What the coach sees, from data the caller already has. */
export async function buildCoachContext(d: {
  goals: Goal[];
  log: PracticeLogEntry[];
  patternRows: PatternKeyRow[];
  ladderRows: ProgressRow[];
  sessions: SessionLogRow[];
  today: string;
  timeZone?: string; // yours, to place saved timestamps on a day
  skip?: string[];
  decisions?: Decision[];
  quizWeak?: { topic: string; misses: number }[];
}): Promise<CoachContext> {
  const active = d.goals.filter(g => g.status === 'active').sort((a, b) => a.position - b.position);
  const goals: CoachGoal[] = [];
  const skills: Record<string, SkillLadder> = {};
  const tunes: Record<string, TuneLadder> = {};
  for (const g of d.goals.filter(g => g.status !== 'done')) {
    const tune = g.kind === 'tune' && g.tuneId ? await findTune(g.tuneId) : undefined;
    goals.push({
      id: g.id,
      kind: g.kind,
      name: tune?.title ?? (g.label || g.conceptId || g.tuneId || 'Goal'),
      tuneId: g.tuneId,
      status: g.status,
      slot: g.status === 'active' ? active.indexOf(g) + 1 : null,
      targetDate: g.targetDate,
      newKeys: g.newKeys,
      rampStreak: g.rampStreak,
    });
    if (g.kind === 'skill') {
      const item = goalItems(g, d.log)[0];
      const pattern = item ? currentPattern(item) : null;
      const conceptId = pattern ? item!.concepts.find(c => patternLine(c, pattern, 'C')) : undefined;
      if (!item || !pattern || !conceptId) continue;
      const rows = d.patternRows.filter(r => r.itemId === item.id && r.pattern === pattern);
      skills[g.id] = {
        itemId: item.id,
        pattern,
        patternName: getPattern(pattern)?.name ?? pattern,
        targetBpm: patternTarget(pattern).bpm,
        minor: isMinor(getConcept(conceptId)),
        rows,
        session: patternSession(rows, { pattern, perSession: g.newKeys, recaps: recapDays(d.sessions, item.id), today: d.today, timeZone: d.timeZone }),
      };
    } else if (tune?.chordChanges.length) {
      const rows = d.ladderRows.filter(r => r.tuneId === tune.id);
      const s = ladderState(tune.chordChanges, rows, d);
      // The step finished before the last one, for "step back"
      const finished = rows.filter(r => rungOf(r.rung) && r.rung !== 'listen').sort((a, b) => b.completedAt.localeCompare(a.completedAt));
      const before = finished[1] ? s.steps.find(st => stepKey(st) === progressKey(finished[1].rung, finished[1])) : undefined;
      const ref = (st: typeof before) => (st ? { rung: st.rung.id, part: st.part ? { startBar: st.part.startBar, endBar: st.part.endBar } : null } : null);
      tunes[g.id] = {
        done: s.done,
        total: s.total,
        next: s.next ? stepText(s.next) : null,
        recap: s.recap ? stepText(s.recap) : null,
        previous: before ? stepText(before) : null,
        recapStep: ref(s.recap ?? undefined),
        previousStep: ref(before),
        newToday: s.newToday,
        reviewDue: s.reviewDue,
      };
    }
  }
  return {
    today: d.today,
    goals,
    skills,
    tunes,
    sessions: d.sessions,
    decisions: (d.decisions ?? []).map(x => ({ kind: x.kind, goalId: x.goalId, reason: x.reason, status: x.status, createdAt: x.createdAt })),
    skip: new Set(d.skip ?? []),
    quizWeak: d.quizWeak ?? [],
    newItems: waitingNewItems(d.log).map(e => ({ topic: shownTitle(e.topic), added: (e.createdAt || '').slice(0, 10) })),
  };
}

/** The same context, loaded fresh (for the after-rung and weekly calls). */
export async function loadCoachContext(skip: string[] = [], day: UserDay = userDay()): Promise<CoachContext> {
  const [log, { goals }, { rows: sessions }, patterns, ladder, decisions, quizWeak] = await Promise.all([
    fetchPracticeLog(),
    fetchGoals(),
    fetchSessionLog(60),
    fetchPatternProgress().catch(() => ({ rows: [] as PatternKeyRow[] })),
    fetchProgress().catch(() => ({ rows: [] as ProgressRow[] })),
    recentDecisions(14),
    quizWeakSpots().catch(() => []),
  ]);
  return buildCoachContext({ goals, log, patternRows: patterns.rows, ladderRows: ladder.rows, sessions, ...day, skip, decisions, quizWeak });
}

/** A decision without its bookkeeping: the proposal to save when the player accepts it. */
export function proposalOf(d: Decision): Proposal {
  const p: Partial<Decision> = { ...d };
  delete p.id;
  delete p.point;
  delete p.createdAt;
  delete p.status;
  return p as Proposal;
}

// ─── Storage ──────────────────────────────────────────────────────────────────

type Row = { id: string; created_at: string; point: string; goal_id: string | null; kind: string; payload: Record<string, unknown>; reason: string; status: string };

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|could not find the table/i.test(e.message ?? ''));

/** Save accepted proposals as decisions. Without the table they're returned, just not kept. */
export async function saveDecisions(point: DecisionPoint, proposals: Proposal[], status: Decision['status'] = 'applied'): Promise<Decision[]> {
  const now = new Date().toISOString();
  const out: Decision[] = proposals.map(p => ({ ...p, id: crypto.randomUUID(), point, createdAt: now, status }));
  if (!out.length) return out;
  const { error } = await supabase.from('coach_decisions').insert(
    out.map(({ id, point, createdAt, status, kind, goalId, reason, ...payload }) => ({
      id,
      created_at: createdAt,
      point,
      goal_id: goalId || null,
      kind,
      payload,
      reason,
      status,
    }))
  );
  if (error && !missing(error)) console.error('Saving coach decisions failed:', error.message);
  return out;
}

export async function recentDecisions(days: number): Promise<Decision[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const { data, error } = await supabase.from('coach_decisions').select('*').gte('created_at', since).order('created_at', { ascending: false });
  if (error) return [];
  return ((data ?? []) as Row[]).map(r => ({
    ...(r.payload as object),
    kind: r.kind,
    goalId: r.goal_id ?? '',
    reason: r.reason,
    id: r.id,
    point: r.point as DecisionPoint,
    createdAt: r.created_at,
    status: r.status as Decision['status'],
  })) as Decision[];
}

/** You chose the usual way: mark the decision overridden (kept for the coach to learn from). */
export async function overrideDecision(id: string): Promise<{ saved: boolean }> {
  const { error } = await supabase.from('coach_decisions').update({ status: 'overridden' }).eq('id', id);
  if (error) {
    if (missing(error)) return { saved: false };
    throw error;
  }
  return { saved: true };
}

// ─── The three decision points ────────────────────────────────────────────────

/** Today's items, when the coach picked them in the same pass (see propose_plan). */
export type CoachPlan = Extract<Proposal, { kind: 'plan' }>;

/**
 * One pass before the session: the coach's changes AND, when the app asks for it (ctx.plan),
 * today's items. Proposals are not saved here: the plan saves the ones it applies.
 */
export async function preSession(ctx: CoachContext): Promise<{ proposals: Proposal[]; plan: CoachPlan | null; summary: string } | null> {
  const planTask = ctx.plan
    ? ` Then plan today's items in the same pass: read get_practice_items and call propose_plan once, with the focus goal (yours or the usual rotation) and its items first. If propose_plan comes back with an error, fix it and call it again.`
    : '';
  const run = await runCoach({
    ctx,
    effort: 'low',
    task: `Before today's session (${ctx.today}). The app has a usual plan from the ladders. Check the active goals and recent sessions, then propose changes only where the evidence supports them: today's focus, a skill goal's new keys or starting tempo, a tune goal's step pace, a short drill, or how many new items join today (when any are waiting and the goals call for a different number than the usual). Usually that's zero to two proposals.${planTask}`,
  });
  if (!run) return null;
  const plan = (run.proposals.find(p => p.kind === 'plan') as CoachPlan | undefined) ?? null;
  return { proposals: run.proposals.filter(p => p.kind !== 'review' && p.kind !== 'plan'), plan, summary: run.summary };
}

export async function afterRung(ctx: CoachContext, r: { goalId: string; rating: number; notes?: string }): Promise<{ decision: Decision | null; summary: string } | null> {
  const goal = ctx.goals.find(g => g.id === r.goalId);
  if (!goal) return null;
  const run = await runCoach({
    ctx,
    effort: 'low',
    task: `${player().name} just ${r.rating <= 2 ? `rated ${r.rating}/5` : 'finished'} a step on the goal "${goal.name}" (id ${goal.id})${r.notes ? `: "${r.notes}"` : ''}. Propose at most one change for the rest of today: a slower starting tempo (propose_tempo) or, for a tune, repeat, repeat_slower or step_back (propose_rung). Propose nothing if carrying on is right.`,
  });
  if (!run) return null;
  const p = run.proposals.find(p => p.kind === 'tempo' || p.kind === 'rung');
  // Saved once the player accepts it, not before
  return { decision: p ? { ...p, id: crypto.randomUUID(), point: 'after-rung', createdAt: new Date().toISOString(), status: 'applied' } : null, summary: run.summary };
}

export async function weekly(ctx: CoachContext): Promise<{ proposals: Decision[]; summary: string } | null> {
  const run = await runCoach({
    ctx,
    effort: 'medium',
    task: `Weekly review (${ctx.today}). Look at the last 7 to 14 days against each goal and its date. Read the session notes and the daily quiz's weak spots (get_quiz_weak_spots) too. Propose what should change this coming week: when to look back at a goal (propose_review), which goal to focus on, new keys, or a drill (a weak quiz spot can become a 2-minute drill on the goal it belongs to). At most four proposals; ${player().name} applies or skips each. End with a summary for ${player().name} of at most three short sentences: how the week went, then any quiz weak spots. Each proposal is shown as its own card under the summary, so don't list or repeat them. Plain text only: no Markdown, bold, lists or headings.`,
  });
  if (!run) return null;
  const now = new Date().toISOString();
  return {
    proposals: run.proposals.filter(p => p.kind !== 'new_items' && p.kind !== 'plan').map(p => ({ ...p, id: crypto.randomUUID(), point: 'weekly' as const, createdAt: now, status: 'applied' as const })),
    summary: run.summary,
  };
}
