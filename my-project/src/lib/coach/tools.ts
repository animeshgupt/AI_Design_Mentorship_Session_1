// The adaptive coach's tools (server-only). The coach reads your goals, ladders and recent
// sessions, and PROPOSES pacing changes. Every proposal is checked against the same rules the
// app plays by (the guardrails) before it's accepted; a rejected one goes back to the coach as
// an error so it can try again. The coach never creates, edits or deletes goals or items: the
// plan applies accepted proposals on top of the usual one, and you can undo each.

import { shownTitle, titleKey } from '@/lib/notation';
import type Anthropic from '@anthropic-ai/sdk';
import {
  keyOrder,
  NEW_KEYS_MAX,
  NEW_KEYS_PER_DAY,
  NEW_KEYS_START,
  START_BPM,
  keyStatus,
  storedKey,
  writtenNames,
  type KeyStatus,
  type PatternKeyRow,
  type PatternSession,
} from '@/lib/patternCoach';
import { addDays } from '@/lib/dates';
import { NEW_STEPS_PER_DAY } from '@/lib/tuneLadder';
import { NOTE_MAX, type SessionLogRow } from '@/lib/sessionLog';
import { DEADLINE_DAYS, NEW_ITEM_MINUTES, NEW_ITEMS_MAX } from '@/lib/newItems';

// ─── What the coach can see ───────────────────────────────────────────────────

export type CoachGoal = {
  id: string;
  kind: 'tune' | 'skill';
  name: string;
  tuneId: string | null;
  status: 'active' | 'next' | 'done';
  slot: number | null; // 1–3 for active goals
  targetDate: string | null;
  newKeys: number; // skills: the key ramp (2–4)
  rampStreak: number;
};

export type SkillLadder = {
  itemId: string;
  pattern: string;
  patternName: string;
  targetBpm: number;
  minor: boolean;
  rows: PatternKeyRow[];
  session: PatternSession; // today's usual plan
};

export type StepRef = { rung: string; part: { startBar: number; endBar: number } | null };

export type TuneLadder = {
  done: number;
  total: number;
  next: string | null; // today's usual new step
  recap: string | null; // the last finished step
  previous: string | null; // the step before that
  recapStep: StepRef | null; // the same two steps, for the tune player to open on
  previousStep: StepRef | null;
  newToday: number;
  reviewDue: string | null;
};

export type CoachContext = {
  today: string;
  goals: CoachGoal[];
  skills: Record<string, SkillLadder>; // by goal id
  tunes: Record<string, TuneLadder>; // by goal id
  sessions: SessionLogRow[]; // newest first
  decisions: { kind: string; goalId: string | null; reason: string; status: string; createdAt: string }[];
  skip: Set<string>; // "kind:goalId" you put back to the usual way today
  quizWeak?: { topic: string; misses: number }[]; // daily-quiz cards missed twice or more
  newItemsMax?: number; // how many of them the session has room for
  newKeysMax?: number; // how many untouched keys a skill goal may start today
  newItems?: { topic: string; added: string }[]; // items added but never played, oldest first
  // The single planning pass: the items the coach may pick from for today's plan, and the
  // minutes it has for them. Absent when the app builds the session in code (a pattern skill).
  plan?: { items: PlanCandidate[]; minMinutes: number; maxMinutes: number };
};

export type PlanCandidate = {
  id: string;
  topic: string;
  goalId: string | null; // the active goal it serves, if any
  technique: boolean;
  details: string; // rating, times, last played, notes, today's pattern or ladder step
};

export type PlanItem = { id: string; minutes: number; why: string; variation: string; key: string };

// ─── What the coach can propose ───────────────────────────────────────────────

export type Proposal =
  | { kind: 'focus'; goalId: string; part: string; reason: string }
  | { kind: 'rung'; goalId: string; action: 'advance' | 'repeat' | 'repeat_slower' | 'step_back'; reason: string }
  | { kind: 'keys'; goalId: string; keys: string[]; reason: string } // keys: concert, from written names
  | { kind: 'tempo'; goalId: string; bpm: number; reason: string }
  | { kind: 'drill'; goalId: string; title: string; minutes: number; reason: string }
  | { kind: 'review'; goalId: string; inDays: number; reason: string }
  | { kind: 'new_items'; goalId: ''; count: number; reason: string } // the whole session, no goal
  | { kind: 'plan'; goalId: string; items: PlanItem[]; weakest: string; reason: string }; // today's items, picked in the same pass

export const PLAN_MAX_ITEMS = 5;
export const CONCERT_KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const MAX_TEMPO_CHANGE = 8;
export const MAX_DRILLS = 2;
const REASON_MAX = 120;

const str = (description: string, extra: object = {}) => ({ type: 'string', description, ...extra });
const reason = str(`One plain-language line the player will see, under ${REASON_MAX} characters.`);
const goalId = str('The goal id from get_goals.');

const tool = (name: string, description: string, properties: Record<string, object>): Anthropic.Beta.BetaTool => ({
  name,
  description,
  strict: true,
  input_schema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
});

export const COACH_TOOLS: Anthropic.Beta.BetaTool[] = [
  tool('get_goals', 'Your goals: active ones by slot, Up next, recent coach decisions, and the new items waiting for their first go.', {}),
  tool(
    'get_ladder_state',
    "One goal's ladder. Skill: each key in written pitch (learned / almost / started / new, best tempo), the key ramp and today's usual new keys. Tune: steps done, today's usual new step, the last step and the one before.",
    { goal_id: goalId }
  ),
  tool('get_recent_sessions', "Logged practice: date, item, minutes, rating 1–5 (optional, often not rated), key (written), pattern, and the player's own one-line note when they wrote one.", {
    days: { type: 'integer', description: 'How many days back, 1–60.' },
  }),
  tool('get_quiz_weak_spots', 'Daily-quiz cards the player has missed twice or more (theory and ear), most-missed first.', {}),
  tool('propose_focus', "Make a goal today's focus instead of the usual rotation.", {
    goal_id: goalId,
    part: str('What to work on within it, e.g. "B section" or "keys Eb and E".'),
    reason,
  }),
  tool('propose_rung', "A tune goal's ladder pace today: advance (a new step), repeat or repeat_slower (the last step again), step_back (the step before).", {
    goal_id: goalId,
    action: { type: 'string', enum: ['advance', 'repeat', 'repeat_slower', 'step_back'] },
    reason,
  }),
  tool('propose_keys', "A skill goal's new keys today, in written pitch (e.g. \"Eb\"), easiest first.", {
    goal_id: goalId,
    keys: { type: 'array', items: { type: 'string' } },
    reason,
  }),
  tool('propose_tempo', "A skill goal's starting tempo today, in BPM.", { goal_id: goalId, bpm: { type: 'integer' }, reason }),
  tool('propose_drill', 'A short extra drill (1–5 min) for an active goal, added to Technique.', {
    goal_id: goalId,
    title: str('Short title, e.g. "Bb–B half-step crossing, slowly".'),
    minutes: { type: 'integer' },
    reason,
  }),
  tool('propose_review', 'Suggest looking back at a goal in this many days (1–60).', {
    goal_id: goalId,
    in_days: { type: 'integer' },
    reason,
  }),
  tool(
    'get_practice_items',
    "The practice items today's plan can use (only when the app asks you to plan the session): id, topic, the active goal it serves, technique or not, and its history (rating 1–5 or not rated, times, last played, notes, today's pattern or tune step). Also the minutes you have.",
    {}
  ),
  tool(
    'propose_plan',
    `Today's items, in the order they're played (technique first, the focus goal's main item last), up to ${PLAN_MAX_ITEMS}. The app adds the warm-up, teacher's work, recaps and the fun ending itself: don't. With a focus goal, only that goal's items, at most one teacher item that isn't tied to a goal, and new (never played) items are kept; with no goals, pick by need: low ratings, long gaps (5+ days is neglected), new items. Minutes must add up to the range get_practice_items gives: at least 3 each, so pick fewer items when it's short. At most one drill that was never played; the app drops the others. why: one sentence on why it was picked today, no instructions. variation (technique only): one way to play it today in at most 12 words (it is read from the music stand), using the item's pattern today when it has one; never name a key or note letter, write {key} and scale degrees instead. key (technique only): the CONCERT key to play, one of ${['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].join(', ')}, varied from day to day; empty for tunes.`,
    {
      goal_id: str("Today's focus goal id, or empty when there are no active goals."),
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: str('An id from get_practice_items.'),
            minutes: { type: 'integer' },
            why: str('One sentence.'),
            variation: str('Technique only; empty otherwise.'),
            key: str("Concert key for technique items (the item's concert_key when it has one); empty otherwise."),
          },
          required: ['id', 'minutes', 'why', 'variation', 'key'],
          additionalProperties: false,
        },
      },
      weakest_topic: str('The topic with the lowest rating among the picked items, or empty.'),
      reason,
    }
  ),
  tool(
    'propose_new_items',
    `How many new items (added but never played, see get_goals → new_items) join today's session, 0 to ${NEW_ITEMS_MAX}, ${NEW_ITEM_MINUTES} min each. The usual: up to ${NEW_ITEMS_MAX} with no active goals, 1 when the focus goal is due within ${DEADLINE_DAYS} days, else 2. get_goals gives today's limit (new_items_max). Propose another number when the goals call for it, e.g. more when an item feeds an active goal, fewer when a goal needs the time.`,
    { count: { type: 'integer' }, reason }
  ),
];

// ─── Guardrails ───────────────────────────────────────────────────────────────

const RANK: Record<KeyStatus, number> = { almost: 0, started: 1, new: 2, learned: 3 };

/** A skill goal's keys in the order new keys are taken: unfinished first, then easiest. */
export function keyCandidates(s: SkillLadder): string[] {
  const byKey = new Map(s.rows.map(r => [r.writtenKey, r]));
  const status = (k: string) => keyStatus(byKey.get(storedKey(k)), s.targetBpm);
  return keyOrder().filter(k => status(k) !== 'learned').sort((a, b) => RANK[status(a)] - RANK[status(b)]);
}

/** Written name → concert key, for this goal's spelling (minor keys spell differently). */
function concertOf(written: string, minor: boolean): string | null {
  const names = writtenNames(keyOrder(), minor);
  const i = names.findIndex(n => n.toLowerCase() === written.trim().toLowerCase());
  return i >= 0 ? keyOrder()[i] : null;
}

/** The tempo the pattern coach would start at today: the best on today's first key, or 60. */
export function baselineBpm(s: SkillLadder): number {
  const first = s.session.newKeys[0] ?? keyCandidates(s)[0];
  const row = first ? s.rows.find(r => r.writtenKey === storedKey(first)) : undefined;
  return row?.bestBpm || START_BPM;
}

/**
 * Check one proposal against the rules. Returns the proposal as the plan will apply it, or an
 * error the coach can read. `accepted` are the ones already accepted this run.
 */
export function check(p: Proposal, ctx: CoachContext, accepted: Proposal[]): { ok: true; proposal: Proposal } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (p.kind === 'plan') return checkPlan(p, ctx);
  if (p.kind === 'new_items') {
    if (!p.reason?.trim()) return fail('Give a reason.');
    if (p.reason.length > REASON_MAX) return fail(`Keep the reason under ${REASON_MAX} characters.`);
    if (ctx.skip.has('new_items:')) return fail('The player chose the usual way for this today. Leave it.');
    const waiting = ctx.newItems?.length ?? 0;
    const max = Math.min(ctx.newItemsMax ?? NEW_ITEMS_MAX, waiting);
    if (!Number.isInteger(p.count) || p.count < 0 || p.count > max)
      return fail(`Pick 0 to ${max}: ${waiting} new item${waiting === 1 ? ' is' : 's are'} waiting, and today has room for ${max}.`);
    return { ok: true, proposal: { ...p, goalId: '' } };
  }
  const goal = ctx.goals.find(g => g.id === p.goalId);
  if (!goal) return fail(`No goal with id ${p.goalId}. Use an id from get_goals.`);
  if (!p.reason?.trim()) return fail('Give a reason.');
  if (p.reason.length > REASON_MAX) return fail(`Keep the reason under ${REASON_MAX} characters.`);
  if (ctx.skip.has(`${p.kind}:${p.goalId}`)) return fail('The player chose the usual way for this today. Leave it.');
  if (p.kind !== 'review' && goal.status !== 'active') return fail('Only active goals can be changed today.');

  switch (p.kind) {
    case 'focus':
      if (p.part.length > 60) return fail('Keep the part short.');
      return { ok: true, proposal: p };

    case 'rung': {
      const t = ctx.tunes[p.goalId];
      if (goal.kind !== 'tune' || !t) return fail('Rung changes are for tune goals. For a skill, use propose_keys or propose_tempo.');
      if (!['advance', 'repeat', 'repeat_slower', 'step_back'].includes(p.action)) return fail('A rung moves one step at most: advance, repeat, repeat_slower or step_back.');
      if (p.action === 'advance') {
        if (!t.next) return fail('Every step of this tune is done.');
        if (t.newToday >= NEW_STEPS_PER_DAY) return fail(`Already ${NEW_STEPS_PER_DAY} new steps today: the daily cap.`);
      }
      if ((p.action === 'repeat' || p.action === 'repeat_slower') && !t.recap) return fail('No step finished yet to repeat.');
      if (p.action === 'step_back' && !t.previous) return fail('No earlier step to go back to.');
      return { ok: true, proposal: p };
    }

    case 'keys': {
      const s = ctx.skills[p.goalId];
      if (goal.kind !== 'skill' || !s) return fail('Keys are for skill goals with a pattern.');
      const ramp = Math.min(NEW_KEYS_MAX, Math.max(NEW_KEYS_START, goal.newKeys));
      const room = Math.max(0, NEW_KEYS_PER_DAY - s.session.learnedToday);
      const max = Math.min(ramp, room);
      if (!p.keys.length || p.keys.length > max) return fail(`Pick 1 to ${max} keys: the ramp is ${ramp} and the daily cap leaves ${room}.`);
      const candidates = keyCandidates(s);
      const window = candidates.slice(0, ramp + 2); // a little choice, but no jumping ahead
      const keys: string[] = [];
      for (const w of p.keys) {
        const k = concertOf(w, s.minor);
        if (!k) return fail(`"${w}" isn't a written key name. Use ${writtenNames(keyOrder(), s.minor).join(', ')}.`);
        if (!candidates.includes(k)) return fail(`${w} is already learned (clean on two days). It comes back as a recap.`);
        if (!window.includes(k)) return fail(`${w} is too far ahead. Pick from ${writtenNames(window, s.minor).join(', ')} (unfinished first, then easy to hard).`);
        if (keys.includes(k)) return fail(`${w} is listed twice.`);
        keys.push(k);
      }
      const fresh = keys.filter(k => keyStatus(s.rows.find(r => r.writtenKey === storedKey(k)), s.targetBpm) === 'new').length;
      if (fresh > (ctx.newKeysMax ?? NEW_KEYS_MAX)) return fail(`Today has room for ${ctx.newKeysMax} untouched key${ctx.newKeysMax === 1 ? '' : 's'}. Pick started ones for the rest, or fewer.`);
      return { ok: true, proposal: { ...p, keys } };
    }

    case 'tempo': {
      const s = ctx.skills[p.goalId];
      if (goal.kind !== 'skill' || !s) return fail('Tempo is for skill goals with a pattern.');
      const base = baselineBpm(s);
      if (!Number.isInteger(p.bpm) || Math.abs(p.bpm - base) > MAX_TEMPO_CHANGE) return fail(`Stay within ${MAX_TEMPO_CHANGE} BPM of ${base} (${base - MAX_TEMPO_CHANGE}–${base + MAX_TEMPO_CHANGE}).`);
      if (p.bpm < 40) return fail('40 BPM is the slowest.');
      return { ok: true, proposal: p };
    }

    case 'drill':
      if (!Number.isInteger(p.minutes) || p.minutes < 1 || p.minutes > 5) return fail('Drills are 1 to 5 minutes.');
      if (!p.title.trim() || p.title.length > 80) return fail('Give the drill a short title.');
      if (accepted.filter(a => a.kind === 'drill').length >= MAX_DRILLS) return fail(`At most ${MAX_DRILLS} drills a session.`);
      return { ok: true, proposal: p };

    case 'review':
      if (!Number.isInteger(p.inDays) || p.inDays < 1 || p.inDays > 60) return fail('Pick 1 to 60 days.');
      return { ok: true, proposal: p };
  }
}

/** Today's items: known ids, each once, up to PLAN_MAX_ITEMS, minutes in range, keys spelled right. */
export function checkPlan(p: Extract<Proposal, { kind: 'plan' }>, ctx: CoachContext): { ok: true; proposal: Proposal } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const plan = ctx.plan;
  if (!plan) return fail("The app builds today's session itself. Don't plan items.");
  if (p.goalId && !ctx.goals.some(g => g.id === p.goalId && g.status === 'active')) return fail(`${p.goalId} isn't an active goal. Use an id from get_goals, or leave it empty.`);
  if (!p.items.length || p.items.length > PLAN_MAX_ITEMS) return fail(`Pick 1 to ${PLAN_MAX_ITEMS} items.`);
  const byId = new Map(plan.items.map(c => [c.id, c]));
  const seen = new Set<string>();
  const items: PlanItem[] = [];
  for (const i of p.items) {
    const c = byId.get(i.id);
    if (!c) return fail(`No item with id ${i.id}. Use ids from get_practice_items.`);
    if (seen.has(i.id)) return fail(`${shownTitle(c.topic)} is listed twice.`);
    seen.add(i.id);
    if (!Number.isInteger(i.minutes) || i.minutes < 2 || i.minutes > 25) return fail(`${shownTitle(c.topic)}: give it 2 to 25 minutes.`);
    const key = i.key.trim();
    if (key && !CONCERT_KEYS.includes(key)) return fail(`"${key}" isn't a concert key. Use one of ${CONCERT_KEYS.join(', ')}, or leave it empty.`);
    if (/\b[A-G](#|b)?\s+(major|minor|dorian|mixolydian|blues)\b/.test(`${i.why} ${i.variation}`))
      return fail(`${shownTitle(c.topic)}: don't name keys in why or variation. Write {key} instead, since the player reads written pitch.`);
    items.push({ id: i.id, minutes: i.minutes, why: i.why.trim(), variation: c.technique ? i.variation.trim() : '', key: c.technique ? key : '' });
  }
  const total = items.reduce((t, i) => t + i.minutes, 0);
  if (total < plan.minMinutes || total > plan.maxMinutes) return fail(`The minutes add up to ${total}. Make them ${plan.minMinutes} to ${plan.maxMinutes}.`);
  const weakest = p.weakest.trim();
  return { ok: true, proposal: { ...p, items, weakest: plan.items.find(c => shownTitle(c.topic) === weakest)?.topic ?? weakest } };
}

// ─── Running a tool call ──────────────────────────────────────────────────────

type Input = Record<string, unknown>;

function proposalOf(name: string, i: Input): Proposal | null {
  const base = { goalId: String(i.goal_id ?? ''), reason: String(i.reason ?? '') };
  switch (name) {
    case 'propose_focus':
      return { kind: 'focus', ...base, part: String(i.part ?? '') };
    case 'propose_rung':
      return { kind: 'rung', ...base, action: i.action as 'advance' };
    case 'propose_keys':
      return { kind: 'keys', ...base, keys: Array.isArray(i.keys) ? i.keys.map(String) : [] };
    case 'propose_tempo':
      return { kind: 'tempo', ...base, bpm: Number(i.bpm) };
    case 'propose_drill':
      return { kind: 'drill', ...base, title: String(i.title ?? ''), minutes: Number(i.minutes) };
    case 'propose_review':
      return { kind: 'review', ...base, inDays: Number(i.in_days) };
    case 'propose_new_items':
      return { kind: 'new_items', goalId: '', count: Number(i.count), reason: base.reason };
    case 'propose_plan': {
      const items = Array.isArray(i.items) ? (i.items as Record<string, unknown>[]) : [];
      return {
        kind: 'plan',
        ...base,
        items: items.map(x => ({ id: String(x.id ?? ''), minutes: Number(x.minutes), why: String(x.why ?? ''), variation: String(x.variation ?? ''), key: String(x.key ?? '') })),
        weakest: String(i.weakest_topic ?? ''),
      };
    }
  }
  return null;
}

function readGoals(ctx: CoachContext) {
  return {
    today: ctx.today,
    goals: ctx.goals.map(g => ({ id: g.id, kind: g.kind, name: g.name, status: g.status, slot: g.slot, target_date: g.targetDate })),
    recent_coach_decisions: ctx.decisions.slice(0, 10),
    new_items: ctx.newItems ?? [],
    ...(ctx.newItemsMax === undefined ? {} : { new_items_max: ctx.newItemsMax }),
  };
}

function readLadder(ctx: CoachContext, id: string) {
  const goal = ctx.goals.find(g => g.id === id);
  if (!goal) return { error: `No goal with id ${id}.` };
  const s = ctx.skills[id];
  if (s) {
    const byKey = new Map(s.rows.map(r => [r.writtenKey, r]));
    return {
      kind: 'skill',
      pattern: s.patternName,
      target_bpm: s.targetBpm,
      keys: keyOrder().map((k, i) => {
        const row = byKey.get(storedKey(k));
        return { key: writtenNames([k], s.minor)[0], difficulty: i + 1, status: keyStatus(row, s.targetBpm), best_bpm: row?.bestBpm ?? 0, last: row?.updatedAt.slice(0, 10) ?? null };
      }),
      learned: s.session.learned.length,
      learned_today: s.session.learnedToday,
      key_ramp: goal.newKeys,
      ramp_streak: goal.rampStreak,
      usual_new_keys_today: writtenNames(s.session.newKeys, s.minor),
      usual_recap_today: s.session.recap ? writtenNames([s.session.recap], s.minor)[0] : null,
      usual_start_bpm: baselineBpm(s),
    };
  }
  const t = ctx.tunes[id];
  if (t) return { kind: 'tune', steps_done: t.done, steps_total: t.total, usual_new_step: t.next, last_step: t.recap, step_before: t.previous, new_steps_today: t.newToday, review_due: t.reviewDue };
  return { kind: goal.kind, note: 'No ladder yet (no chords, or no pattern item).' };
}

function readSessions(ctx: CoachContext, days: number) {
  const n = Math.min(60, Math.max(1, Math.round(days) || 14));
  const since = addDays(ctx.today, -n);
  const noteSince = addDays(ctx.today, -14);
  return ctx.sessions
    .filter(r => r.practiced_at >= since)
    .slice(0, 80)
    .map(r => ({
      date: r.practiced_at,
      item: shownTitle(r.topic),
      minutes: r.minutes_practiced,
      rating: r.self_rating || 'not rated', // the rating is optional
      key: r.key ? writtenNames([r.key])[0] : null,
      pattern: r.pattern ?? null,
      // Notes from the last 14 days only, one line each
      ...(r.notes && r.practiced_at >= noteSince ? { note: r.notes.slice(0, NOTE_MAX) } : {}),
    }));
}

/** Run one tool call. Proposals that pass the guardrails are added to `accepted`. */
export function runTool(name: string, input: Input, ctx: CoachContext, accepted: Proposal[]): { content: string; isError: boolean } {
  const ok = (v: unknown) => ({ content: JSON.stringify(v), isError: false });
  if (name === 'get_goals') return ok(readGoals(ctx));
  if (name === 'get_ladder_state') {
    const r = readLadder(ctx, String(input.goal_id ?? ''));
    return 'error' in r ? { content: String(r.error), isError: true } : ok(r);
  }
  if (name === 'get_recent_sessions') return ok(readSessions(ctx, Number(input.days)));
  if (name === 'get_quiz_weak_spots') return ok(ctx.quizWeak ?? []);
  if (name === 'get_practice_items') {
    if (!ctx.plan) return { content: "Not today: the app builds this session itself from the skill's keys.", isError: true };
    return ok({
      minutes: `${ctx.plan.minMinutes}–${ctx.plan.maxMinutes}`, items: ctx.plan.items.map(i => ({
        ...i,
        topic: shownTitle(i.topic),
        // propose_plan takes concert keys: the one behind the written key in the title
        ...(titleKey(i.topic) ? { concert_key: titleKey(i.topic) } : {}),
      })),
    });
  }
  const p = proposalOf(name, input);
  if (!p) return { content: `Unknown tool ${name}.`, isError: true };
  const r = check(p, ctx, accepted);
  if (!r.ok) return { content: r.error, isError: true };
  // One proposal per kind and goal (new_items: per session): a later one replaces the earlier (drills add up)
  const same = p.kind === 'drill' ? -1 : accepted.findIndex(a => a.kind === p.kind && (a.goalId === p.goalId || p.kind === 'plan'));
  if (same >= 0) accepted.splice(same, 1, r.proposal);
  else accepted.push(r.proposal);
  return ok({ accepted: true });
}
