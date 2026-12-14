import { NextResponse, type NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { fetchPracticeLog } from '@/lib/notion';
import { fetchPracticeItemStates } from '@/lib/practiceItems';
import { buildBriefPrompt } from '@/lib/prompt';
import { fetchSessionLog } from '@/lib/sessionLog';
import { parseTechniqueItem, writtenKeyName } from '@/lib/notation';
import { isRoutineId, pickWarmup, routine, routineId } from '@/lib/routine';
import { currentPattern } from '@/lib/progression';
import { entry, starterInventory, virtualTuneEntry, STARTER_PREFIX } from '@/lib/starter';
import { tunePrep } from '@/lib/tunePrep';
import { computeGoalProgress, fetchGoals, goalItems, goalRef, pickFocusGoal, sessionsBeforeToday } from '@/lib/goals';
import { findTune } from '@/lib/tunesStore';
import { fetchProgress } from '@/lib/tuneProgress';
import { ladderState, stepText, type ProgressRow } from '@/lib/tuneLadder';

// For each tune item: today's new step on the learning ladder and a short recap of the last
// one ("B section, Melody by ear; recap A section, Roots"). The tune player opens on the same.
async function tuneProgressFor(log: { id: string; tune: string }[], rows: ProgressRow[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const e of log.filter(e => e.tune)) {
    const tune = await findTune(e.tune);
    if (!tune || !tune.chordChanges.length) continue;
    const s = ladderState(tune.chordChanges, rows.filter(r => r.tuneId === tune.id));
    out[e.id] = s.next
      ? `learning ladder: new step today ${stepText(s.next)}${s.recap ? `; short recap of ${stepText(s.recap)}` : ''} (${s.done} of ${s.total} steps done)`
      : `learning ladder done${s.reviewDue ? `, next review due ${s.reviewDue}` : ''}`;
  }
  return out;
}

/** Tunes whose spaced review is due today or earlier, most overdue first. */
async function tunesDueForReview(rows: ProgressRow[], today: string): Promise<{ tuneId: string; title: string }[]> {
  const out: { tuneId: string; title: string; due: string }[] = [];
  for (const id of new Set(rows.map(r => r.tuneId))) {
    const tune = await findTune(id);
    if (!tune) continue;
    const s = ladderState(tune.chordChanges, rows.filter(r => r.tuneId === id));
    if (!s.next && s.reviewDue && s.reviewDue <= today) out.push({ tuneId: id, title: tune.title, due: s.reviewDue });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// Haiku doesn't reliably hit the 30-40 min target it's asked for in the
// prompt — scale item minutes toward the midpoint deterministically instead
// of trusting the model's arithmetic.
function normalizeMinutes(items: any[], min = 30, max = 40, target = 35): any[] {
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
  const searchTerm = parsed ? parsed.label : topic;
  const q = encodeURIComponent(`${searchTerm} jazz saxophone`);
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

// The fun ending that closes a goal session (the video's 4th part): a tune you already know,
// chosen in code — the best-rated other tune item — else the goal tune's learned parts.
const FUN_ENDING_MINUTES = 5;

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

// ?goal=<id>: build today's session around that active goal (the play button on a goal card)
export async function GET(req: NextRequest) {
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

    // Today's focus: one active goal (due soon, else practiced longest ago). The session is
    // built around it; the other active goals get their turn in later sessions.
    const { goals } = await fetchGoals().catch(() => ({ goals: [] }));
    const progress = goals.length ? await computeGoalProgress(goals, baseLog).catch(() => []) : [];
    const todayKey = new Date().toISOString().slice(0, 10);
    const askedFor = req.nextUrl.searchParams.get('goal');
    const { rows: ladderRows } = await fetchProgress().catch(() => ({ rows: [] as ProgressRow[] }));
    const focus =
      progress.find(g => g.id === askedFor && g.status === 'active') ??
      pickFocusGoal(progress, todayKey, await sessionsBeforeToday(todayKey).catch(() => 0));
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

    const log = baseLog.map(entry => {
      const state = states[entry.id];
      if (!state) return entry;
      return {
        ...entry,
        selfRating: state.lastRating,
        lastPracticed: state.lastPracticed,
        timesPracticed: state.timesPracticed,
        totalMinutes: state.totalMinutes,
      };
    });

    // A year of history: enough for the warm-up rotation (which exercise is longest unplayed)
    // and for last session's topic set below.
    const { rows: recentSessionRows } = await fetchSessionLog(365);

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

    // The model plans what's left of the 30–40 minute session after the warm-up (and, in a goal
    // session, the fun ending).
    const reserved = warmupMinutes + (focus ? FUN_ENDING_MINUTES : 0);
    const planMin = 30 - reserved;
    const planMax = 40 - reserved;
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
            mainMinutes: 17,
            otherRefs: progress.filter(g => g.status === 'active' && g.id !== focus.id).map(goalRef),
          }
        : undefined;

    const client = new Anthropic();
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: buildBriefPrompt(log, previousTopics, {
            warmup,
            warmupMinutes,
            minMinutes: planMin,
            maxMinutes: planMax,
            starting,
            tuneProgress: await tuneProgressFor(log, ladderRows),
            goal,
          }),
        },
      ],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '';
    // Strip markdown code fences if Claude wraps the JSON
    const jsonStr = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const brief = JSON.parse(jsonStr);

    // The app owns the warm-up and there's no cool-down: drop any warm-up/warm-down/cool-down
    // item the model picked anyway (the old Notion items still exist until they're archived),
    // then fit the rest into the post-warm-up budget.
    // Only items from the inventory: drop anything the model made up (it can, with a tiny log)
    const known = new Set(log.map(e => e.id));
    brief.items = brief.items.filter((i: { notionId?: string }) => !!i.notionId && known.has(i.notionId));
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
        brief.items = normalizeMinutes(brief.items, planMin - goal.mainMinutes, planMax - goal.mainMinutes, mid - goal.mainMinutes);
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
        ...brief.items.filter((i: { notionId: string }) => i.notionId === goal.mainItemId),
      ];
    }

    const logById = Object.fromEntries(log.map(e => [e.id, e]));
    brief.items = brief.items.map((item: any) => {
      // The key drives the written notation — drop anything that isn't a plain key name rather
      // than render wrong notes; the player then just shows no notation for that item.
      const key: string | undefined =
        typeof item.key === 'string' && /^[A-G](#|b)?$/.test(item.key.trim()) ? item.key.trim() : undefined;

      // The model writes {key} instead of naming keys (prompt rule 3). Fill it with the alto's
      // written key — the same name the notation uses — so the text can never contradict the staff.
      const fillKey = (text?: string) =>
        text?.replace(/\{key\}(\s+minor)?/gi, (_match: string, minor?: string) => {
          const name = key ? writtenKeyName(key, !!minor) : null;
          return name ? `${name}${minor ?? ''}` : `today's key${minor ?? ''}`;
        });

      return {
        ...item,
        key,
        why: fillKey(item.why),
        variation: fillKey(item.variation),
        sheetMusicUrl: logById[item.notionId]?.sheetMusicUrl ?? '',
        // Today's pattern comes from code (the prompt told the model which one to use), so it's
        // logged with the session and can move the item up its ladder.
        pattern: logById[item.notionId] ? (currentPattern(logById[item.notionId]) ?? undefined) : undefined,
      };
    });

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
    const dueReview = (await tunesDueForReview(ladderRows, todayKey)).find(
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
    } else if (goal) {
      // Something you know: a tune from a finished goal, else your best-rated other tune item
      const doneTunes = new Set(progress.filter(g => g.status === 'done' && g.tuneId).map(g => g.tuneId));
      const tuneItems = log.filter(e => e.tune && e.id !== goal.mainItemId);
      const known =
        tuneItems.find(e => doneTunes.has(e.tune)) ??
        tuneItems.filter(e => e.selfRating >= 3).sort((a, b) => b.selfRating - a.selfRating)[0];
      const learnedParts = goal.kind === 'tune' ? `, or the parts of ${goal.title} you've learned along with the recording` : '';
      brief.items.push({
        notionId: routineId('fun-ending'),
        topic: 'Fun ending: play something you know',
        minutes: FUN_ENDING_MINUTES,
        why: known
          ? `Play ${known.topic} for fun${learnedParts}. Record yourself if you like.`
          : `Play anything you know by heart${learnedParts}. Record yourself if you like.`,
        isTechnique: false,
        routine: true,
      });
    }
    brief.totalMinutes = brief.items.reduce((s: number, i: any) => s + i.minutes, 0);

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
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
