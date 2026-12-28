import { NextResponse, type NextRequest } from 'next/server';
import { askClaude, CapReachedError } from '@/lib/spend';
import { fetchPracticeLog } from '@/lib/notion';
import { fetchPracticeItemStates } from '@/lib/practiceItems';
import { buildBriefPrompt, libraryFields } from '@/lib/prompt';
import { fetchSessionLog } from '@/lib/sessionLog';
import { lastPlayedByKey } from '@/lib/keysPlayed';
import { horn } from '@/lib/player';
import { fetchAssignments } from '@/lib/assignmentStore';
import { assignmentItems, MAX_BLOCK_MINUTES, playsOf, todayShare, trimKeyCard, type Assignment } from '@/lib/assignments';
import { parseTechniqueItem, shownTitle, writtenKeyName } from '@/lib/notation';
import { isRoutineId, pickWarmup, routine, routineId } from '@/lib/routine';
import { daysBetween, userDay, type UserDay } from '@/lib/dates';
import { currentPattern } from '@/lib/progression';
import { fetchPatternProgress } from '@/lib/patternProgress';
import {
  isMinor,
  relatedExercise,
  storedKey,
  recapDays,
  patternLine,
  patternSession,
  tuneKeyOf,
  todayKeysText,
  writtenNames,
  type PatternSession,
} from '@/lib/patternCoach';
import { getConcept, getPattern } from '@/lib/library';
import type { PracticeLogEntry } from '@/lib/notion';
import { entry, starterInventory, virtualTuneEntry, STARTER_PREFIX } from '@/lib/starter';
import { tunePrep } from '@/lib/tunePrep';
import { NEW_ITEM_MINUTES, usualNewItemCount, waitingNewItems } from '@/lib/newItems';
import { expandBreakdowns } from '@/lib/itemBreakdown';
import { knownLick, newLick } from '@/lib/licks';
import { fitMinutes, limitNewKeys, NEW_THINGS_MAX, newShare, SESSION_MAX, SESSION_MIN } from '@/lib/sessionLoad';
import { orderTuneDrills } from '@/lib/tuneDrills';
import {
  computeGoalProgress,
  fetchGoals,
  goalItems,
  goalRef,
  itemGoal,
  pickFocusGoal,
  sessionsBeforeToday,
  upcomingFocus,
  type Goal,
  type GoalProgress,
} from '@/lib/goals';
import { checkGoalsNow } from '@/lib/goalActions';
import { allTunes, findTune } from '@/lib/tunesStore';
import { tuneFacts } from '@/lib/materials';
import { fetchProgress } from '@/lib/tuneProgress';
import { ladderState, stepText, type ProgressRow } from '@/lib/tuneLadder';
import { buildCoachContext, preSession, recentDecisions, saveDecisions, type CoachPlan, type Decision } from '@/lib/coach/decisions';
import { decided, decisionViews, drillItems, rungStep, rungText, withTimeout, PLAN_TIMEOUT_MS } from '@/lib/coach/apply';
import type { CoachContext, PlanCandidate } from '@/lib/coach/tools';
import { quizWeakPlan } from '@/lib/quizStore';
import { quizWeakCard, QUIZ_WEAK_MINUTES } from '@/lib/quizWeak';
import { withPlayer } from '@/lib/playerServer';

// One Opus pass can take 10 to 20 seconds (the Today screen shows a loader)
export const maxDuration = 60;

// For each tune item: today's new step on the learning ladder and a short recap of the last
// one ("B section, Melody by ear; recap A section, Roots"). The tune player opens on the same.
async function tuneProgressFor(log: { id: string; tune: string }[], rows: ProgressRow[], day: UserDay): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of log.filter(e => e.tune)) {
    const tune = await findTune(e.tune);
    if (!tune || !tune.chordChanges.length) continue;
    const s = ladderState(tune.chordChanges, rows.filter(r => r.tuneId === tune.id), day);
    out[e.id] = s.next
      ? `learning ladder: new step today ${stepText(s.next)}${s.recap ? `; short recap of ${stepText(s.recap)}` : ''} (${s.done} of ${s.total} steps done)`
      : `learning ladder done${s.reviewDue ? `, next review due ${s.reviewDue}` : ''}`;
  }
  return out;
}

/** Tunes whose spaced review is due today or earlier, most overdue first. */
async function tunesDueForReview(rows: ProgressRow[], day: UserDay): Promise<{ tuneId: string; title: string }[]> {
  const out: { tuneId: string; title: string; due: string }[] = [];
  for (const id of new Set(rows.map(r => r.tuneId))) {
    const tune = await findTune(id);
    if (!tune) continue;
    const s = ladderState(tune.chordChanges, rows.filter(r => r.tuneId === id), day);
    if (!s.next && s.reviewDue && s.reviewDue <= day.today) out.push({ tuneId: id, title: tune.title, due: s.reviewDue });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Haiku doesn't reliably hit the 30-35 min target it's asked for in the
// prompt — scale item minutes toward the midpoint deterministically instead
// of trusting the model's arithmetic.
function normalizeMinutes(items: any[], min: number, max: number, target: number): any[] {
  if (!items.length) return items;
  const sum = items.reduce((s, i) => s + i.minutes, 0);
  if (sum >= min && sum <= max) return items;

  const scale = target / sum;
  const scaled = items.map(i => ({ ...i, minutes: Math.max(1, Math.round(i.minutes * scale)) }));

  const diff = target - scaled.reduce((s, i) => s + i.minutes, 0);
  if (diff !== 0) {
    const largest = scaled.reduce((maxI, i, idx, arr) => (i.minutes > arr[maxI].minutes ? idx : maxI), 0);
    scaled[largest] = { ...scaled[largest], minutes: Math.max(1, scaled[largest].minutes + diff) };
  }

  return scaled;
}

async function fetchYouTubeLink(topic: string): Promise<{ url: string; title: string } | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;

  // Search on the parsed, canonical scale/arpeggio name (e.g. "F# melodic minor scale")
  // rather than the raw topic string where possible — the raw string can carry workbook
  // annotations or looser phrasing that makes the search less specific than it could be.
  const parsed = parseTechniqueItem(topic);
  // In the key the player reads: a saxophone lesson names written keys
  const searchTerm = shownTitle(parsed ? parsed.label : topic);
  const q = encodeURIComponent(`${searchTerm} jazz ${horn().short} saxophone`);
  const endpoint = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${q}&type=video&maxResults=1&key=${key}`;

  try {
    const res = await fetch(endpoint);
    const data = await res.json();
    const item = data.items?.[0];
    if (!item) return null;
    return {
      url: `https://www.youtube.com/watch?v=${item.id.videoId}`,
      title: item.snippet.title,
    };
  } catch {
    return null;
  }
}

// The fun ending that closes a goal session (the video's 4th part): a tune due for review, else a lick
// you know, else something you know. Never anything new.
// Left out on a day with a new lick: the lick is the fun part (the owner). Its minutes stay free, so
// that session is shorter rather than fuller.
const FUN_ENDING_MINUTES = 5;
const NEW_LICK_MINUTES = 5;
// The goal tune's time: about half of what's planned, within these
const GOAL_MINUTES = { min: 10, max: 17 };

/** Without a lick to repeat yet: a tune from a finished goal, else your best-rated other one. */
function somethingYouKnow(log: PracticeLogEntry[], progress: GoalProgress[], mainItemId: string, learnedTune?: string): BuiltItem {
  const done = new Set(progress.filter(g => g.status === 'done' && g.tuneId).map(g => g.tuneId));
  const tunes = log.filter(e => e.tune && e.id !== mainItemId);
  const known = tunes.find(e => done.has(e.tune)) ?? tunes.filter(e => e.selfRating >= 3).sort((a, b) => b.selfRating - a.selfRating)[0];
  return {
    notionId: routineId('fun-ending'),
    topic: 'Fun ending: play something you know',
    minutes: FUN_ENDING_MINUTES,
    why: `Play ${known?.topic ?? 'anything you know by heart'}${learnedTune ? `, or the parts of ${learnedTune} you've learned` : ''}, just for fun.`,
    isTechnique: false,
    routine: true,
    part: 'fun',
  };
}

// The goal tune's item gets about half the session; take the difference from the other items.
function giveGoalItemHalf<T extends { notionId: string; minutes: number }>(items: T[], goalItemId: string, goalMinutes: number): T[] {
  const goalItem = items.find(i => i.notionId === goalItemId);
  if (!goalItem || goalItem.minutes >= goalMinutes - 2) return items;
  const others = items.filter(i => i !== goalItem);
  const othersTotal = others.reduce((s, i) => s + i.minutes, 0);
  const room = othersTotal + goalItem.minutes - goalMinutes;
  if (room <= 0 || !others.length) return items;
  return items.map(i =>
    i === goalItem ? { ...i, minutes: goalMinutes } : { ...i, minutes: Math.max(3, Math.round((i.minutes / othersTotal) * room)) }
  );
}

/**
 * The items a session may plan: never one tied to a goal that isn't active (its Tune field
 * points at a removed, waiting or finished goal). With a focus goal, only that goal's items plus
 * at most one ungrouped teacher item (the least recently played) and today's new items.
 */
function plannable(log: PracticeLogEntry[], focusItems: PracticeLogEntry[] | null, activeRefs: Set<string>, newCount: number): PracticeLogEntry[] {
  const tooNew = new Set(waitingNewItems(log).slice(newCount).map(e => e.id));
  const free = log.filter(e => (!e.forTune || activeRefs.has(e.forTune)) && !tooNew.has(e.id));
  if (!focusItems) return free;
  const ids = new Set(focusItems.map(e => e.id));
  const fresh = waitingNewItems(free).slice(0, newCount).filter(e => !ids.has(e.id));
  const teacher = free
    .filter(e => !ids.has(e.id) && !fresh.includes(e) && !e.forTune && !e.tune && e.source === 'Teacher')
    .sort((a, b) => (a.lastPracticed || '').localeCompare(b.lastPracticed || ''))[0];
  return [...focusItems, ...(teacher ? [teacher] : []), ...fresh];
}

/** "Weakest" only when it's true: the lowest rating among at least two rated items in the plan. */
function honestWeakest(topic: string | undefined, items: { topic: string; notionId: string }[], byId: Record<string, PracticeLogEntry>): string | undefined {
  const rated = items.map(i => byId[i.notionId]).filter((e): e is PracticeLogEntry => !!e && e.selfRating > 0);
  if (rated.length < 2 || !topic) return undefined;
  const lowest = Math.min(...rated.map(e => e.selfRating));
  const pick = rated.find(e => e.topic === topic);
  return pick && pick.selfRating === lowest ? topic : undefined;
}

type BuiltItem = Record<string, unknown> & { notionId: string; topic: string; minutes: number };

type Coached = Record<string, { session: PatternSession; minor: boolean; conceptId: string; pattern: string }>;

/** A 2-minute recap card for an active goal that isn't today's focus, or null if nothing's learned yet. */
async function goalRecapCard(g: GoalProgress, log: PracticeLogEntry[], coached: Coached, ladderRows: ProgressRow[]): Promise<BuiltItem | null> {
  if (g.kind === 'tune' && g.tuneId) {
    const tune = await findTune(g.tuneId);
    if (!tune?.chordChanges.length) return null;
    const s = ladderState(tune.chordChanges, ladderRows.filter(r => r.tuneId === tune.id));
    if (!s.recap) {
      // Nothing learned yet: a first look, so the goal is in the plan from day 1
      return {
        notionId: routineId(`first-look-tune:${tune.id}`),
        topic: `First look: ${tune.title}`,
        minutes: 2,
        why: `Listen to ${tune.title} for 30 seconds, then sing its first phrase. It gets its own session soon.`,
        isTechnique: false,
        routine: true,
        part: 'technique',
      };
    }
    return {
      notionId: routineId(`recap-tune:${tune.id}`),
      topic: `Recap: ${tune.title}, ${stepText(s.recap)}`,
      minutes: 2,
      why: `Keeps ${tune.title} warm while another goal has the focus.`,
      isTechnique: true,
      routine: true,
      part: 'technique',
    };
  }
  const item = goalItems(g, log)[0];
  const c = item ? coached[item.id] : undefined;
  if (!item || !c) return null;
  const key = c.session.recap ?? c.session.learned.at(-1);
  const concept = getConcept(c.conceptId);
  if (!key) {
    // Nothing learned yet: hear the pattern in its first key, so the goal is in the plan from day 1
    const first = c.session.newKeys[0] ?? c.session.order[0];
    const firstName = writtenNames([first], c.minor)[0];
    return {
      notionId: routineId(`first-look:${item.id}`),
      topic: `First look: ${concept?.name ?? g.label}, ${(getPattern(c.pattern)?.name ?? c.pattern).toLowerCase()}, in ${firstName}`,
      minutes: 2,
      why: `${g.label || concept?.name} gets its own session soon.`,
      variation: 'Press Hear it and play along once, slowly.',
      isTechnique: true,
      routine: true,
      part: 'technique',
      key: first,
      coach: { itemId: item.id, conceptId: c.conceptId, pattern: c.pattern, recap: null, newKeys: [first] },
    };
  }
  const name = writtenNames([key], c.minor)[0];
  return {
    notionId: routineId(`recap:${item.id}`),
    topic: `Recap: ${concept?.name ?? g.label}, ${(getPattern(c.pattern)?.name ?? c.pattern).toLowerCase()}, in ${name}`,
    minutes: 2,
    why: `Keeps ${g.label || concept?.name} going while another goal has the focus: once through in ${name}.`,
    isTechnique: true,
    routine: true,
    part: 'technique',
    key,
    coach: { itemId: item.id, conceptId: c.conceptId, pattern: c.pattern, recap: key, newKeys: [] },
  };
}

/** What the coach can plan from: items not tied to a waiting or finished goal, with their history. */
function planCandidates(log: PracticeLogEntry[], goals: Goal[], tuneSteps: Record<string, string>, today: string): PlanCandidate[] {
  const active = goals.filter(g => g.status === 'active');
  const refOf = new Map(active.map(g => [goalRef(g), g.id]));
  return log
    .filter(e => !e.forTune || refOf.has(e.forTune))
    .map(e => {
      const days = e.lastPracticed ? daysBetween(e.lastPracticed, today) : null;
      const goalId = (e.forTune && refOf.get(e.forTune)) || active.find(g => g.kind === 'tune' && g.tuneId && g.tuneId === e.tune)?.id || null;
      return {
        id: e.id,
        topic: e.topic,
        goalId,
        technique: !e.tune,
        details: [
          e.selfRating ? `rating ${e.selfRating}/5` : 'not rated',
          `played ${e.timesPracticed}x`,
          days == null ? 'never played' : `last ${days}d ago`,
          e.source === 'Teacher' ? 'from your teacher' : '',
          e.notes ? `notes: ${e.notes.slice(0, 120)}` : '',
          libraryFields(e),
          tuneSteps[e.id] ?? '',
        ]
          .filter(Boolean)
          .join(' | '),
      };
    });
}

/** The coach's picked items in the planner's shape (the same fixing-up runs on both). */
function briefFromPlan(plan: CoachPlan, log: PracticeLogEntry[]) {
  const byId = new Map(log.map(e => [e.id, e]));
  const items = plan.items.flatMap(i => {
    const e = byId.get(i.id);
    if (!e) return [];
    const technique = !e.tune;
    return [{ notionId: i.id, topic: e.topic, minutes: i.minutes, why: i.why, isTechnique: technique, ...(technique && i.variation ? { variation: i.variation } : {}), ...(technique && i.key ? { key: i.key } : {}) }];
  });
  return { items, totalMinutes: items.reduce((t, i) => t + i.minutes, 0), weakestTopic: plan.weakest || undefined };
}

/** Today's items without a model: lowest rated first, then longest unplayed; technique before tunes. */
function plainBrief(log: PracticeLogEntry[]) {
  const chosen = [...log]
    .sort((a, b) => a.selfRating - b.selfRating || (a.lastPracticed || '').localeCompare(b.lastPracticed || '') || a.timesPracticed - b.timesPracticed)
    .slice(0, 4)
    .sort((a, b) => Number(!!a.tune) - Number(!!b.tune));
  const items = chosen.map(e => ({
    notionId: e.id,
    topic: e.topic,
    minutes: 8,
    why: e.lastPracticed ? 'One of your lowest rated or longest unplayed.' : "You haven't played this one yet.",
    isTechnique: !e.tune,
  }));
  return { items, totalMinutes: items.reduce((t, i) => t + i.minutes, 0), weakestTopic: chosen[0]?.topic };
}

// ?goal=<id>: build today's session around that active goal (the play button on a goal card)
export const GET = withPlayer(async (req: NextRequest) => {
  try {
    const notionLog = await fetchPracticeLog();
    // Starting blank: with no Notion items, plan from starter items (core Foundations concepts
    // and one suggested tune) so there's always a session to play.
    const starting = notionLog.length === 0;

    // Supabase practice_items is the system-memory source of truth for state
    // used in plan generation; Notion's own fields are the fallback for items
    // that haven't been practiced (and thus written to Supabase) yet.
    const states = await fetchPracticeItemStates();
    const baseLog = starting ? starterInventory() : notionLog;
    // Your items with what's in Supabase (last rating, times, minutes)
    const withState = (e: PracticeLogEntry): PracticeLogEntry => {
      const st = states[e.id];
      return st ? { ...e, selfRating: st.lastRating, lastPracticed: st.lastPracticed, timesPracticed: st.timesPracticed, totalMinutes: st.totalMinutes } : e;
    };

    // Today's focus: one active goal (due soon, else practiced longest ago). The session is
    // built around it; the other active goals get their turn in later sessions.
    const { goals: allGoals } = await fetchGoals().catch(() => ({ goals: [] as Goal[] }));
    // The goal check, before anything is planned: a goal whose tune, skill or practice item was
    // deleted or archived is left out of today's plan and shown on the plan card to fix
    const goalCheck = await checkGoalsNow(allGoals, notionLog);
    const goals = goalCheck.live;
    const progress = goals.length ? await computeGoalProgress(goals, baseLog).catch(() => []) : [];
    // Your date, not the server's (UTC on Vercel): in a US evening that's already tomorrow
    const day = userDay(req);
    const todayKey = day.today;
    const askedFor = req.nextUrl.searchParams.get('goal');
    const { rows: ladderRows } = await fetchProgress().catch(() => ({ rows: [] as ProgressRow[] }));
    const sessionsSoFar = await sessionsBeforeToday(todayKey).catch(() => 0);
    // A year of history: enough for the warm-up rotation (which exercise is longest unplayed)
    // and for last session's topic set below.
    const { rows: recentSessionRows } = await fetchSessionLog(365);
    const patternRows = await fetchPatternProgress().catch(() => ({ configured: false, rows: [] }));

    // Teacher's work: today's share of each active assignment, one card holding today's keys, in
    // Technique. Capped at MAX_BLOCK_MINUTES in all; keys that don't fit roll over (they weren't played).
    // New things share one limit (sessionLoad.ts): the goal has half, teacher's keys and items you
    // added have the rest.
    const hasGoal = goals.some(g => g.status === 'active');
    const waiting = waitingNewItems(baseLog.map(withState)).length;
    const { room, teacherKeys } = newShare({ hasGoal, waiting });
    let teacherNew = 0;
    const teacherWork: ReturnType<typeof assignmentItems> = [];
    for (const a of (await fetchAssignments().catch(() => ({ assignments: [] as Assignment[] }))).assignments) {
      if (a.status !== 'active') continue;
      const plays = playsOf(recentSessionRows, a.id).filter(p => p.day < todayKey);
      const share = todayShare(a, plays, todayKey, Math.max(0, teacherKeys - teacherNew));
      if (!share.keys.length) continue; // only new keys left, and no room for them today
      for (const card of assignmentItems(a, share)) {
        const left = (hasGoal ? 10 : MAX_BLOCK_MINUTES) - teacherWork.reduce((t, c) => t + c.minutes, 0);
        // Work without keys can't lose some of them, so it gets shorter instead
        const fits = card.assignment.keys ? trimKeyCard(card, left) : left >= 3 || card.minutes <= left ? { ...card, minutes: Math.min(card.minutes, left) } : null;
        if (!fits) continue;
        teacherWork.push(fits);
        const keys = fits.assignment.keys ?? [fits.key ?? null];
        teacherNew += keys.filter(k => !plays.some(p => p.key === k)).length;
      }
    }
    const teacherMinutes = teacherWork.reduce((t, c) => t + c.minutes, 0);

    // Quiz weak spots go into the plan by themselves: the most-missed card, a few minutes on the horn
    const { spots: quizWeak, notes: weakNotes } = await quizWeakPlan().catch(() => ({ spots: [] as { topic: string; misses: number }[], notes: null }));
    // Room for added items; at least one, so what you add is always on its way in
    const newItemsMax = Math.max(waiting ? 1 : 0, room - teacherNew);
    // A new lick takes a new key's place. It waits while an item you added does, and until you've
    // started on a goal: a first drill comes before a first lick.
    const activeRefSet = new Set(goals.filter(g => g.status === 'active').flatMap(g => [goalRef(g), ...(g.tuneId ? [g.tuneId] : [])]));
    const started = baseLog.map(withState).some(e => (activeRefSet.has(e.forTune) || activeRefSet.has(e.tune)) && !e.tune && !!e.lastPracticed);
    const lick = started && !waiting ? newLick(recentSessionRows, todayKey, NEW_LICK_MINUTES) : null;
    const lickMinutes = lick ? NEW_LICK_MINUTES : 0;
    // Untouched keys a skill goal may start today
    const newKeysMax = Math.max(1, NEW_THINGS_MAX - teacherNew - (waiting ? 1 : 0) - (lick ? 1 : 0));
    // The quiz's weak spot only joins when the rest leaves room for it
    const taken = routine.warmup.minutes + teacherMinutes + lickMinutes + Math.min(waiting, newItemsMax) * NEW_ITEM_MINUTES + (hasGoal ? FUN_ENDING_MINUTES + 2 * GOAL_MINUTES.min : 0);
    const weakCard = taken + QUIZ_WEAK_MINUTES <= SESSION_MAX ? quizWeakCard(quizWeak[0], weakNotes) : null;
    const weakMinutes = weakCard ? QUIZ_WEAK_MINUTES : 0;

    // Adaptive coach: before the plan is built, it may change today's focus, a skill goal's new
    // keys or starting tempo, a tune goal's step, or add a short drill, within the ladders' rules.
    // ?coach=off (used by tests; the app never sends it), no active goals, a failure or 8 seconds without an answer: the usual plan.
    // ?skip=kind:goalId,… are the changes you put back to the usual way today.
    const coachOn = req.nextUrl.searchParams.get('coach') !== 'off' && goals.some(g => g.status === 'active');
    const skip = (req.nextUrl.searchParams.get('skip') ?? '').split(',').filter(Boolean);
    let coachCtx: CoachContext | null = null;
    // One pass: when today may be planned by a model (any active goal the app can't build in code),
    // the coach also picks the items, and the Haiku planner below is only the fallback.
    const coachRun = coachOn
      ? await withTimeout(
          (async () => {
            coachCtx = await buildCoachContext({
              goals,
              log: baseLog,
              patternRows: patternRows.rows,
              ladderRows,
              sessions: recentSessionRows,
              ...day,
              skip,
              decisions: await recentDecisions(14),
              quizWeak,
            });
            coachCtx.newItemsMax = newItemsMax;
            coachCtx.newKeysMax = newKeysMax;
            const activeIds = goals.filter(g => g.status === 'active').map(g => g.id);
            if (activeIds.some(id => !coachCtx!.skills[id])) {
              const reservedNow = routine.warmup.minutes + FUN_ENDING_MINUTES + teacherMinutes + weakMinutes + lickMinutes;
              coachCtx.plan = {
                items: planCandidates(baseLog.map(withState), goals, await tuneProgressFor(baseLog, ladderRows, day), todayKey),
                minMinutes: Math.max(5, SESSION_MIN - reservedNow),
                maxMinutes: SESSION_MAX - reservedNow,
              };
            }
            return preSession(coachCtx);
          })(),
          // Planning in the same pass takes longer: the Today screen shows a loader meanwhile
          PLAN_TIMEOUT_MS
        )
      : null;
    const coachPlan: CoachPlan | null = coachRun?.plan ?? null;
    // A goal you picked yourself wins over the coach's focus. Saved only once they're applied.
    const decisions: Decision[] = coachRun
      ? await saveDecisions('pre-session', coachRun.proposals.filter(p => !(p.kind === 'focus' && askedFor)))
      : [];
    const coachFocus = decided(decisions, 'focus');
    const focus =
      progress.find(g => g.id === askedFor && g.status === 'active') ??
      progress.find(g => g.id === coachFocus?.goalId && g.status === 'active') ??
      // The goal the coach planned today's items around
      (askedFor ? undefined : progress.find(g => g.id === coachPlan?.goalId && g.status === 'active')) ??
      pickFocusGoal(progress, todayKey, sessionsSoFar);
    // The coach's items fit only the goal it planned for (or a day with no goals)
    const usePlan = !!coachPlan && (coachPlan.goalId ? coachPlan.goalId === focus?.id : !focus);
    // Off: no coach field at all, so the response is exactly the usual planner's
    const coachOut = coachRun && coachCtx ? { summary: coachRun.summary, decisions: decisionViews(decisions, coachCtx) } : coachOn ? null : undefined;
    const drills = drillItems(decisions);
    const drillMinutes = drills.reduce((t, d) => t + d.minutes, 0);
    // "Focus today: … · Next session: … · Then: …" for the plan card
    const upcoming = upcomingFocus(progress, todayKey, sessionsSoFar).filter(g => g.id !== focus?.id);
    const goalName = async (g: GoalProgress) => (g.kind === 'tune' && g.tuneId ? ((await findTune(g.tuneId))?.title ?? g.tuneId) : g.label);
    const focusLine = focus
      ? {
          focus: await goalName(focus),
          slot: progress.filter(g => g.status === 'active').sort((a, b) => a.position - b.position).indexOf(focus) + 1,
          next: upcoming[0] ? await goalName(upcoming[0]) : null,
          then: upcoming[1] ? await goalName(upcoming[1]) : null,
        }
      : null;
    const goalTune = focus?.kind === 'tune' && focus.tuneId ? await findTune(focus.tuneId) : undefined;
    // A goal without its item in the log yet gets a stand-in (no Notion page)
    if (goalTune && !baseLog.some(e => e.tune === goalTune.id)) baseLog.push(virtualTuneEntry(goalTune));
    if (focus?.kind === 'skill' && focus.conceptId && !goalItems(focus, baseLog).length) {
      baseLog.push({ ...entry(`${STARTER_PREFIX}skill:${focus.conceptId}`, focus.label, [focus.conceptId]), forTune: goalRef(focus) });
    }
    // No practice items picked for the goal tune yet: stand in with the coach's top suggestion
    // from each part of the form (up to 3), so the technique part of the session has something
    // tied to the goal. Like starter items they have no Notion page until the player adds them.
    if (goalTune && !baseLog.some(e => e.forTune === goalTune.id)) {
      for (const s of tunePrep(goalTune).suggestions.slice(0, 3)) {
        baseLog.push({
          ...entry(`${STARTER_PREFIX}prep:${goalTune.id}:${s.id}`, s.topic, [s.conceptId]),
          pattern: s.pattern,
          forTune: goalTune.id,
        });
      }
    }

    const log = baseLog.map(withState);

    // New items today: as many as your goals leave room for (see newItems.ts), or the coach's number
    const newCount = Math.min(
      waiting,
      newItemsMax,
      decided(decisions, 'new_items')?.count ??
        usualNewItemCount({ waiting, activeGoals: progress.filter(g => g.status === 'active').length, focusTargetDate: focus?.targetDate, today: todayKey })
    );

    // Pattern coach: per concept item, today's recap key (the learned key most overdue) and new
    // keys (the tune's own key first, then easiest first; as many as its goal's ramp allows). The brief's key for the item
    // becomes the first of them.
    const patternToday: Record<string, { session: PatternSession; minor: boolean; conceptId: string; pattern: string; tuneKey?: string; lastPlayed: Record<string, string> }> = {};
    const untouchedKey: Record<string, (k: string) => boolean> = {};
    const tuneById = new Map((await allTunes()).map(t => [t.id, t]));
    for (const e of log) {
      const pattern = currentPattern(e);
      const conceptId = pattern ? e.concepts.find(c => patternLine(c, pattern, 'C')) : undefined;
      if (!pattern || !conceptId) continue;
      const owner = itemGoal(progress, log, e.id);
      const minor = isMinor(getConcept(conceptId));
      // An item that prepares a tune starts in the tune's key, so it's useful there right away
      const tuneKey = tuneKeyOf(e, minor, tuneById.get(e.forTune));
      const lastPlayed = lastPlayedByKey(recentSessionRows, e.id, pattern, todayKey);
      const usual = patternSession(patternRows.rows.filter(r => r.itemId === e.id && r.pattern === pattern), {
        pattern,
        first: tuneKey,
        perSession: owner?.newKeys,
        recaps: recapDays(recentSessionRows, e.id),
        lastPlayed,
        ...day,
      });
      // The coach's new keys for this goal, if it picked them (already checked against the ramp)
      const coachKeys = owner ? decided(decisions, 'keys', owner.id) : undefined;
      const untouched = (k: string) => !lastPlayed[k] && !patternRows.rows.some(r => r.itemId === e.id && r.pattern === pattern && r.writtenKey === storedKey(k));
      untouchedKey[e.id] = untouched;
      const wanted = coachKeys ? coachKeys.keys : usual.newKeys;
      const isFocus = focus?.kind === 'skill' && owner?.id === focus.id;
      patternToday[e.id] = {
        session: { ...usual, newKeys: isFocus ? limitNewKeys(wanted, untouched, newKeysMax) : wanted },
        minor,
        conceptId,
        pattern,
        tuneKey,
        lastPlayed,
      };
    }

    // Warm-up: chosen in code, not by the model — the pool exercise least recently logged.
    // Rows are newest first, so the first date seen per id is its latest.
    const lastLogged: Record<string, string> = {};
    for (const r of recentSessionRows) if (isRoutineId(r.notion_id)) lastLogged[r.notion_id] ??= r.practiced_at;
    const warmup = pickWarmup(lastLogged);
    const warmupMinutes = routine.warmup.minutes;

    // Last session's topic set, routine items excluded (the warm-up rotates by design) — gives the
    // freshness rule (prompt.ts rule 10) something to compare against, and lets us flag an
    // identical repeat in the UI (see repeatWarning below).
    const mostRecentDate = recentSessionRows[0]?.practiced_at;
    const previousTopics = mostRecentDate
      ? [
          ...new Set(
            recentSessionRows
              .filter(r => r.practiced_at === mostRecentDate && !isRoutineId(r.notion_id))
              .map(r => r.topic)
          ),
        ]
      : [];

    // The model plans what's left of the session after the warm-up (and, in a goal
    // session, the fun ending).
    const reserved = warmupMinutes + (focus ? FUN_ENDING_MINUTES : 0) + teacherMinutes + weakMinutes + lickMinutes;
    const planMin = Math.max(5, SESSION_MIN - reserved);
    const planMax = SESSION_MAX - reserved;
    // The goal's main item gets the new-material half: the tune itself, or the skill's item
    const goalItem = focus
      ? goalTune
        ? log.find(e => e.tune === goalTune.id)
        : goalItems(focus, log)[0]
      : undefined;
    const goal =
      focus && goalItem
        ? {
            kind: focus.kind,
            ref: goalRef(focus),
            title: goalTune?.title ?? focus.label,
            mainItemId: goalItem.id,
            mainMinutes: Math.min(GOAL_MINUTES.max, Math.max(GOAL_MINUTES.min, Math.round(planMax / 2))),
            otherRefs: progress.filter(g => g.status === 'active' && g.id !== focus.id).map(goalRef),
          }
        : undefined;

    // A 2-minute recap for each other active goal, at the end of Technique: a skill's most
    // overdue learned key, a tune's last finished step. Goals with nothing learned yet are skipped.
    // A first look at one of them is a new thing too: one at most, when there's room.
    const goalNew = focus?.kind === 'skill' && goalItem ? (patternToday[goalItem.id]?.session.newKeys ?? []).filter(k => untouchedKey[goalItem.id]?.(k)).length : 2;
    let firstLooks = Math.min(1, Math.max(0, NEW_THINGS_MAX - goalNew - teacherNew - newCount - (lick ? 1 : 0)));
    const otherRecaps: BuiltItem[] = [];
    for (const g of progress.filter(g => g.status === 'active' && g.id !== focus?.id)) {
      const card = await goalRecapCard(g, log, patternToday, ladderRows);
      if (card && (!card.topic.startsWith('First look') || firstLooks-- > 0)) otherRecaps.push(card);
    }

    // A skill goal with a pattern coach: the whole session is built here, in four parts.
    //   Warm-up · Technique (a spaced recap of a learned key, a related foundation exercise in
    //   today's keys, one ungrouped teacher item if any, the other goals' recaps) · New (one
    //   time-boxed card per new key, after a new lick if one's due) · teacher's work · Fun.
    // Freshness comes from the keys moving on, so no model call is needed.
    const coached = goalItem ? patternToday[goalItem.id] : undefined;
    if (focus?.kind === 'skill' && goalItem && coached && !coached.session.done) {
      const s = coached.session;
      const minor = coached.minor;
      const concept = getConcept(coached.conceptId)!;
      const patternName = getPattern(coached.pattern)?.name ?? coached.pattern;
      const newKeys = s.newKeys.length ? s.newKeys : s.order.filter(k => !s.learned.includes(k)).slice(0, 2);
      const names = writtenNames(newKeys, minor);
      const related = relatedExercise(coached.conceptId, newKeys[0]);
      const fresh = waitingNewItems(log).slice(0, newCount).filter(e => e.id !== goalItem.id);
      const teacher = plannable(log, [goalItem], new Set(), newCount).find(e => e.id !== goalItem.id && !fresh.includes(e));
      const tempo = decided(decisions, 'tempo', focus.id);
      const coach = (itemId: string, conceptId: string, pattern: string, recap: string | null, keys: string[], of?: { index: number; total: number }) => ({
        itemId,
        conceptId,
        pattern,
        recap,
        newKeys: keys,
        ...(of ? { of } : {}),
        ...(tempo && itemId === goalItem.id && !recap ? { bpm: tempo.bpm } : {}),
      });
      const ramp = focus.newKeys ?? 2;
      const rampText = `${newKeys.length} new key${newKeys.length === 1 ? '' : 's'} today${ramp < 4 ? ' (ramping up)' : ''}`;
      const items: BuiltItem[] = [
        {
          notionId: routineId(warmup.id),
          topic: warmup.name,
          minutes: warmupMinutes,
          why: warmup.description,
          isTechnique: false,
          routine: true,
          part: 'warmup',
        },
      ];
      if (s.recap) {
        const recapName = writtenNames([s.recap], minor)[0];
        items.push({
          notionId: routineId(`recap:${goalItem.id}`),
          topic: `Recap: ${concept.name}, ${patternName.toLowerCase()}, in ${recapName}`,
          minutes: 3,
          why: `Once through in ${recapName}, a key you've learned and due for a look again, at its target tempo.`,
          isTechnique: true,
          routine: true,
          part: 'technique',
          key: s.recap,
          coach: coach(goalItem.id, coached.conceptId, coached.pattern, s.recap, []),
        });
      }
      if (related) {
        const rc = getConcept(related.conceptId)!;
        const rp = getPattern(related.pattern)?.name ?? related.pattern;
        items.push({
          notionId: routineId(`related:${related.conceptId}:${related.pattern}`),
          topic: `${rc.name}, ${rp.toLowerCase()}, in ${names.join(', ')}`,
          minutes: teacherWork.length || lick ? 3 : teacher ? 5 : 6,
          why: `Gets today's keys under your fingers before the ${concept.type} itself.`,
          isTechnique: true,
          routine: true,
          part: 'technique',
          key: newKeys[0],
          coach: coach(routineId(`related:${related.conceptId}`), related.conceptId, related.pattern, null, newKeys),
        });
      }
      if (teacher) {
        items.push({
          notionId: teacher.id,
          topic: teacher.topic,
          minutes: 5,
          why: 'From your teacher.',
          isTechnique: true,
          part: 'technique',
          sheetMusicUrl: teacher.sheetMusicUrl ?? '',
          pattern: currentPattern(teacher) ?? undefined,
        });
      }
      for (const e of fresh) {
        items.push({
          notionId: e.id,
          topic: e.topic,
          minutes: NEW_ITEM_MINUTES,
          why: 'New: you added it, so it gets its first go today.',
          isTechnique: true,
          part: 'technique',
          sheetMusicUrl: e.sheetMusicUrl ?? '',
          pattern: currentPattern(e) ?? undefined,
        });
      }
      items.push(...(weakCard ? [weakCard] : []), ...otherRecaps, ...drills, ...(lick ? [lick] : []));
      // New: one time-boxed card per key, sharing what the rest of the session leaves.
      // The first card is the goal's own item (its rating goes to Notion); the rest are logged
      // to session_log only. A key not clean when its time is up comes first next session.
      const left = SESSION_MAX - FUN_ENDING_MINUTES - teacherMinutes - items.reduce((t, i) => t + i.minutes, 0);
      const newMinutes = Math.min(GOAL_MINUTES.max, Math.max(GOAL_MINUTES.min, 3 * newKeys.length, left));
      newKeys.forEach((k, i) => {
        const minutes = Math.floor(newMinutes / newKeys.length) + (i < newMinutes % newKeys.length ? 1 : 0);
        const status = s.almost.includes(k) ? 'clean once already: clean again today to learn it' : '';
        items.push({
          notionId: i === 0 ? goalItem.id : routineId(`key:${goalItem.id}:${k}`),
          topic: `${concept.name} · ${names[i]}`,
          minutes,
          why: [
            i === 0 ? `${focus.label || concept.name} is today's goal: ${rampText}, ${names.join(' and ')}.` : '',
            `${patternName}, ${names[i]}, about ${minutes} min.`,
            status && `${names[i]} is ${status}.`,
          ]
            .filter(Boolean)
            .join(' '),
          isTechnique: true,
          routine: i > 0,
          part: 'new',
          key: k,
          sheetMusicUrl: goalItem.sheetMusicUrl ?? '',
          pattern: coached.pattern,
          coach: coach(goalItem.id, coached.conceptId, coached.pattern, null, [k], { index: i, total: newKeys.length }),
        });
      });
      // Teacher's work after the new keys, while those are fresh, then an ending you know
      const ending = lick ? [] : [knownLick(recentSessionRows, todayKey, FUN_ENDING_MINUTES) ?? somethingYouKnow(log, progress, goalItem.id)];
      items.push(...teacherWork, ...ending);
      const fixed = new Set<string>([routineId(warmup.id), ...ending.map(i => i.notionId), ...teacherWork.map(c => c.notionId)]);
      const fitted = fitMinutes(items, SESSION_MAX, i => (fixed.has(i.notionId) ? i.minutes : i.part === 'new' ? 3 : 2));
      // Items you broke down in the Coach chat: one card per key, with notation
      const planned = expandBreakdowns(fitted, log, recentSessionRows, todayKey);
      return NextResponse.json({
        items: planned,
        totalMinutes: planned.reduce((t, i) => t + i.minutes, 0),
        weakestTopic: undefined,
        youtube: null,
        log,
        repeatWarning: false,
        goal: { kind: focus.kind, title: focus.label || concept.name },
        focusLine,
        coach: coachOut,
        goalCheck: goalCheck.stale,
        tunes: tuneFacts(await allTunes()),
      });
    }

    // Everything else: the model plans from the items this session may use
    const activeRefs = new Set(progress.filter(g => g.status === 'active').map(goalRef));
    const planLog = plannable(log, focus ? goalItems(focus, log).concat(goalItem && !goalItems(focus, log).includes(goalItem) ? [goalItem] : []) : null, activeRefs, newCount);

    // The coach's call on a tune goal's step: the planner is told, and the tune player opens on it
    const rungTexts: Record<string, string> = {};
    const rungSteps: Record<string, NonNullable<ReturnType<typeof rungStep>>> = {};
    for (const d of decisions) {
      if (d.kind !== 'rung' || !coachCtx) continue;
      const tuneId = progress.find(g => g.id === d.goalId)?.tuneId;
      const item = tuneId ? log.find(e => e.tune === tuneId) : undefined;
      const text = rungText(d, coachCtx);
      const step = rungStep(d, coachCtx);
      if (item && text) rungTexts[item.id] = text;
      if (item && step) rungSteps[item.id] = step;
    }

    // The coach already picked today's items in its pass: no second model call. Without it (coach
    // off, too slow or no plan), Haiku plans as before.
    const haikuBrief = async () => {
      const message = await askClaude('plan', async client => client.messages.create({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        messages: [
          {
            role: 'user',
            content: buildBriefPrompt(planLog, previousTopics, {
              warmup,
              warmupMinutes,
              minMinutes: planMin,
              maxMinutes: planMax,
              starting,
              tuneProgress: {
                ...(await tuneProgressFor(log, ladderRows, day)),
                ...rungTexts,
                ...Object.fromEntries(
                  Object.entries(patternToday).map(([id, p]) => [
                    id,
                    `pattern coach: ${p.session.learned.length}/12 keys at target tempo; today a short recap then ${p.session.newKeys.length} new keys (the app picks them)`,
                  ])
                ),
              },
              goal,
              today: todayKey,
            }),
          },
        ],
      }));

      const raw = message.content[0].type === 'text' ? message.content[0].text : '';
      // Strip markdown code fences if Claude wraps the JSON
      const jsonStr = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
      return JSON.parse(jsonStr);
    };
    // At the month's cap there's no model: a plain plan by the same priorities, so there's always one
    let coachPaused: string | undefined;
    const brief =
      usePlan && coachPlan
        ? briefFromPlan(coachPlan, log)
        : await haikuBrief().catch(err => {
            if (!(err instanceof CapReachedError)) throw err;
            coachPaused = err.message;
            return plainBrief(planLog);
          });

    // The app owns the warm-up and there's no cool-down: drop any warm-up/warm-down/cool-down
    // item the model picked anyway (the old Notion items still exist until they're archived),
    // then fit the rest into the post-warm-up budget.
    // Only items from the inventory: drop anything the model made up (it can, with a tiny log)
    const known = new Set(planLog.map(e => e.id));
    brief.items = brief.items.filter((i: { notionId?: string }) => !!i.notionId && known.has(i.notionId));
    // Items you just added are in for sure: the model may not leave them out
    for (const e of waitingNewItems(planLog).slice(0, newCount)) {
      if (brief.items.some((i: { notionId: string }) => i.notionId === e.id)) continue;
      brief.items.push({ notionId: e.id, topic: e.topic, minutes: NEW_ITEM_MINUTES, why: 'New: you added it, so it gets its first go today.', isTechnique: true });
    }
    // One untouched drill or key across the goal's drills, and none on a new lick's day. A drill you
    // haven't started comes before another key of one you have. The rest wait for a later session.
    let newDrills = lick ? 0 : 1;
    const drillsIn: PracticeLogEntry[] = orderTuneDrills<{ notionId: string }>(brief.items, log).flatMap(i => log.find(e => e.id === i.notionId && !!e.forTune && e.id !== goal?.mainItemId) ?? []);
    const unstarted = drillsIn.filter(e => !e.lastPracticed && !patternRows.rows.some(r => r.itemId === e.id));
    const keepOne = unstarted.length === drillsIn.length ? 1 : 0;
    const dropped = new Set(unstarted.slice(Math.max(newDrills, keepOne)).map(e => e.id));
    newDrills = Math.max(0, newDrills - (unstarted.length - dropped.size));
    for (const e of drillsIn) {
      const p = patternToday[e.id];
      if (!p || dropped.has(e.id)) continue;
      const before = p.session.newKeys;
      const mine = unstarted.includes(e) ? 1 : newDrills;
      const newKeys = limitNewKeys(before, untouchedKey[e.id], mine);
      if (!unstarted.includes(e)) newDrills -= newKeys.filter(untouchedKey[e.id]).length;
      // Played, but not in today's keys: the first one anyway, a drill needs a key
      p.session = { ...p.session, newKeys: newKeys.length ? newKeys : before.slice(0, 1) };
    }
    brief.items = brief.items.filter((i: { notionId: string }) => !dropped.has(i.notionId));
    // Fewer items rather than a minute or two each: the one you played last sits this one out
    if (goal) {
      const fits = Math.max(1, Math.floor((planMax - GOAL_MINUTES.min) / 3));
      const lastPlayed = (id: string) => log.find(e => e.id === id)?.lastPracticed ?? '';
      const rest = brief.items.map((i: { notionId: string }) => i.notionId).filter((id: string) => id !== goal.mainItemId);
      // Never played first (an added item always gets its turn), then the longest unplayed
      const kept = new Set([goal.mainItemId, ...rest.sort((a: string, b: string) => lastPlayed(a).localeCompare(lastPlayed(b))).slice(0, fits)]);
      brief.items = brief.items.filter((i: { notionId: string }) => kept.has(i.notionId));
    }
    brief.items = normalizeMinutes(
      brief.items.filter(
        (i: { notionId?: string; topic?: string }) => !isRoutineId(i.notionId) && !/\b(warm[- ]?up|warm[- ]?down|cool[- ]?down)\b/i.test(i.topic ?? '')
      ),
      planMin,
      planMax,
      Math.round((planMin + planMax) / 2)
    );
    if (goal) {
      // The goal tune is the new material: make sure it's in, last, with about half the time
      if (!brief.items.some((i: { notionId: string }) => i.notionId === goal.mainItemId)) {
        // The model left it out: fit the rest into what's left, then add it
        const mid = Math.round((planMin + planMax) / 2);
        brief.items = normalizeMinutes(brief.items, Math.max(0, planMin - goal.mainMinutes), Math.max(3, planMax - goal.mainMinutes), Math.max(3, mid - goal.mainMinutes));
        brief.items.push({
          notionId: goal.mainItemId,
          topic: goalItem!.topic,
          minutes: goal.mainMinutes,
          why: goal.kind === 'tune' ? `${goal.title} is today's goal: its next part.` : `${goal.title} is today's goal.`,
          isTechnique: goal.kind === 'skill',
        });
      }
      brief.items = giveGoalItemHalf(brief.items, goal.mainItemId, goal.mainMinutes);
      brief.items = [
        ...brief.items.filter((i: { notionId: string }) => i.notionId !== goal.mainItemId),
        ...(weakCard ? [weakCard] : []),
        ...otherRecaps,
        ...drills,
        ...(lick ? [lick] : []),
        ...brief.items
          .filter((i: { notionId: string }) => i.notionId === goal.mainItemId)
          .map((i: { minutes: number }) => ({ ...i, part: 'new', minutes: Math.max(GOAL_MINUTES.min, i.minutes - 2 * otherRecaps.length - drillMinutes) })),
        // After the new material, so that comes while you're fresh
        ...teacherWork,
      ];
    } else brief.items.push(...teacherWork, ...(weakCard ? [weakCard] : []), ...drills);

    // Whatever was added on the way, the session keeps its length
    const teacherIds = new Set(teacherWork.map(c => c.notionId));
    brief.items = fitMinutes(brief.items as BuiltItem[], SESSION_MAX - warmupMinutes - (goal ? FUN_ENDING_MINUTES : 0), i =>
      teacherIds.has(i.notionId as (typeof teacherWork)[number]['notionId']) ? i.minutes : i.notionId === goal?.mainItemId ? GOAL_MINUTES.min : 2
    );

    // A tune's drills one after another, the familiar scale before the progressions
    brief.items = orderTuneDrills(brief.items, log);

    const logById = Object.fromEntries(log.map(e => [e.id, e]));
    brief.items = brief.items.map((item: any) => {
      // The key drives the written notation — drop anything that isn't a plain key name rather
      // than render wrong notes; the player then just shows no notation for that item.
      // Pattern coach items: today's first new key (or the recap) comes from code, not the model
      const coached = patternToday[item.notionId];
      const coachKey = coached ? (coached.session.newKeys[0] ?? coached.session.recap ?? undefined) : undefined;
      const key: string | undefined =
        coachKey ?? (typeof item.key === 'string' && /^[A-G](#|b)?$/.test(item.key.trim()) ? item.key.trim() : undefined);

      // The model writes {key} instead of naming keys (prompt rule 3). Fill it with the player's
      // written key — the same name the notation uses — so the text can never contradict the staff.
      const fillKey = (text?: string) =>
        text?.replace(/\{key\}(\s+minor)?/gi, (_match: string, minor?: string) => {
          const name = key ? writtenKeyName(key, !!minor) : null;
          return name ? `${name}${minor ?? ''}` : `today's key${minor ?? ''}`;
        });

      return {
        ...item,
        key,
        ...(coached?.tuneKey ? { tuneKey: coached.tuneKey } : {}),
        ...(coached ? { lastPlayed: coached.lastPlayed, todayKeys: coached.session.newKeys } : {}),
        // The app names today's keys itself, in written pitch, so they match the staff
        why: [fillKey(item.why), coached && todayKeysText(coached.session, coached.minor) && `Today: ${todayKeysText(coached.session, coached.minor)}.`]
          .filter(Boolean)
          .join(' '),
        variation: fillKey(item.variation),
        sheetMusicUrl: logById[item.notionId]?.sheetMusicUrl ?? '',
        // Today's pattern comes from code (the prompt told the model which one to use), so it's
        // logged with the session and can move the item up its ladder.
        pattern: logById[item.notionId] ? (currentPattern(logById[item.notionId]) ?? undefined) : undefined,
        ...(rungSteps[item.notionId] ? { tuneStep: rungSteps[item.notionId] } : {}),
      };
    });

    // Items you broke down in the Coach chat: one card per key, with notation
    brief.items = expandBreakdowns(brief.items, log, recentSessionRows, todayKey);

    // The warm-up always opens the session, at a fixed length (not renormalized).
    brief.items.unshift({
      notionId: routineId(warmup.id),
      topic: warmup.name,
      minutes: warmupMinutes,
      why: warmup.description,
      isTechnique: false,
      routine: true,
    });
    // A tune due for its spaced review takes the fun ending: its own item, so the tune player
    // opens on the Review step
    const dueReview = (await tunesDueForReview(ladderRows, day)).find(
      d => !brief.items.some((i: { notionId: string }) => logById[i.notionId]?.tune === d.tuneId)
    );
    const reviewItem = dueReview ? log.find(e => e.tune === dueReview.tuneId) : undefined;
    if (goal && dueReview) {
      brief.items.push({
        notionId: reviewItem?.id ?? routineId('fun-ending'),
        topic: reviewItem ? `Review: ${dueReview.title}` : 'Fun ending: play something you know',
        minutes: FUN_ENDING_MINUTES,
        why: `${dueReview.title} is due for review: play it from memory with the recording.`,
        isTechnique: false,
        routine: !reviewItem,
      });
    } else if (goal && !lick) {
      brief.items.push(
        knownLick(recentSessionRows, todayKey, FUN_ENDING_MINUTES) ?? somethingYouKnow(log, progress, goal.mainItemId, goal.kind === 'tune' ? goal.title : undefined)
      );
    }
    brief.totalMinutes = brief.items.reduce((s: number, i: any) => s + i.minutes, 0);
    brief.weakestTopic = honestWeakest(brief.weakestTopic, brief.items, logById);

    const youtube = brief.weakestTopic
      ? await fetchYouTubeLink(brief.weakestTopic)
      : null;

    // Validation check for the freshness guideline (prompt.ts rule 10): the model is trusted to
    // vary the plan on its own, but if today's set is identical to last session's regardless,
    // surface that to the user rather than let it pass silently.
    const todayTopics = new Set(brief.items.filter((i: { routine?: boolean }) => !i.routine).map((i: { topic: string }) => i.topic));
    const repeatWarning =
      previousTopics.length > 0 &&
      previousTopics.length === todayTopics.size &&
      previousTopics.every(t => todayTopics.has(t));

    return NextResponse.json({
      ...brief,
      youtube,
      log,
      repeatWarning,
      goal: goal ? { kind: goal.kind, title: goal.title } : undefined,
      focusLine,
      coach: coachOut,
      goalCheck: goalCheck.stale,
      tunes: tuneFacts(await allTunes()),
      planner: usePlan ? 'coach' : coachPaused ? 'plain' : 'haiku',
      coachPaused,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
});
