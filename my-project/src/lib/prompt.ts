import { PracticeLogEntry } from './notion';
import { getConcept, getPattern } from './library';
import { horn } from './player';
import { daysBetween, localDateKey } from './dates';
import { currentPattern, patternStep } from './progression';
import type { RoutineExercise } from './routine';
import { SESSION_MAX, SESSION_MIN } from './sessionLoad';

// How an item's concepts and today's pattern read to the model, e.g.
// "concepts: Melodic minor (scale) | pattern today: In 3rds — Skip a note each time … (step 2 of 7)".
// Today's pattern is decided in code (src/lib/progression.ts), never by the model.
export function libraryFields(e: PracticeLogEntry): string {
  const concepts = (e.concepts ?? [])
    .map(id => getConcept(id))
    .filter(c => !!c)
    .map(c => `${c.name} (${c.type})`);
  const patternId = currentPattern(e);
  const pattern = getPattern(patternId ?? undefined);
  const step = pattern ? patternStep(e, pattern.id) : null;
  return [
    concepts.length ? `concepts: ${concepts.join(', ')}` : '',
    pattern ? `pattern today: ${pattern.name} — ${pattern.description}${step ? ` (step ${step.step} of ${step.of})` : ''}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

export function buildBriefPrompt(
  log: PracticeLogEntry[],
  previousTopics: string[] = [],
  // The warm-up the app has already put first (chosen by rotation in code), and the minutes
  // left for the items the model plans. Without a warm-up the model plans the full session.
  opts: {
    warmup?: RoutineExercise;
    warmupMinutes?: number;
    minMinutes?: number;
    maxMinutes?: number;
    starting?: boolean; // the player's own log is empty; the inventory is starter items
    // Tune items: where the player is in learning the tune, by item id, e.g.
    // "learning ladder: next step B section, Roots (7 of 19 steps done)"
    tuneProgress?: Record<string, string>;
    // The goal tune: the session is built around it (the video's 4-part shape). The app adds
    // the warm-up first and the fun ending (a lick, or a tune's review) last; the model plans technique + new material.
    // Today's focus goal: a tune or a skill. ref is how its items point at it (Tune field
    // "for:<ref>"); otherRefs are the other active goals, which get their turn another day.
    goal?: { kind: 'tune' | 'skill'; ref: string; title: string; mainItemId: string; mainMinutes: number; otherRefs: string[] };
    today?: string; // your date (YYYY-MM-DD); the server's own day can already be tomorrow
  } = {}
): string {
  const today = opts.today ?? localDateKey();
  const minMinutes = opts.minMinutes ?? SESSION_MIN;
  const maxMinutes = opts.maxMinutes ?? SESSION_MAX;

  const rows = log
    .map(e => {
      const daysSince = e.lastPracticed
        ? daysBetween(e.lastPracticed, today)
        : 999;
      // Technique items linked to the goal tune (Practice Log Tune field "for:<tune id>")
      const goalMark = !opts.goal || e.id === opts.goal.mainItemId
        ? ''
        : e.forTune === opts.goal.ref
          ? "serves today's goal"
          : e.forTune && opts.goal.otherRefs.includes(e.forTune)
            ? "another goal's item, not today's focus"
            : '';
      const lib = [libraryFields(e), opts.tuneProgress?.[e.id] ?? '', goalMark].filter(Boolean).join(' | ');
      return `- id: ${e.id} | topic: ${e.topic} | rating: ${e.selfRating}/5 | times: ${e.timesPracticed} | minutes: ${e.totalMinutes} | last: ${e.lastPracticed || 'never'} (${daysSince}d ago) | notes: ${e.notes || 'none'}${lib ? ` | ${lib}` : ''}`;
    })
    .join('\n');

  const previousSessionNote = previousTopics.length
    ? `\nLast session's items: ${previousTopics.join(', ')}`
    : '';

  const warmupNote = opts.warmup
    ? `\nAlready scheduled by the app (do NOT include it in your output): a ${opts.warmupMinutes ?? 5}-minute warm-up opens the session — ${opts.warmup.name}: ${opts.warmup.description}. You plan only what comes after it.`
    : '';

  const g = opts.goal;
  const goalNote = g
    ? `\n\nGOAL SESSION. Today's focus is the player's goal: ${g.kind === 'tune' ? `learning the tune "${g.title}"` : `the skill "${g.title}"`}. Build the session around it, in this order (the app already adds the warm-up before and a short "play something you know" ending after — do NOT output those):
- Technique tied to the goal: 1–3 items marked "serves today's goal", at their "pattern today". Prefer the lowest-rated or least-practiced of them.${g.kind === 'skill' ? ' If there are none, pick 1–2 technique items from the inventory whose concepts lead into the skill.' : ''} Skip items marked "another goal's item" unless neglected 7+ days. At most one technique item that was never played. Only add an unmarked item if it is neglected (rule 2) and time allows.
- New material: ${g.kind === 'tune' ? `the goal tune item (id ${g.mainItemId}) for about ${g.mainMinutes} minutes — as the LAST item, working on its "learning ladder" next step.` : `the skill item (id ${g.mainItemId}) for about ${g.mainMinutes} minutes — as the LAST item, in a key it hasn't had recently, at its "pattern today".`}
In each technique item's why, say how it serves ${g.title}${g.kind === 'tune' ? ' and which part, if its topic or concepts make that clear (e.g. "the B section\'s II–V–I")' : ''}. These goal rules override rules 1–2 where they conflict.`
    : '';

  return `You are a jazz saxophone practice coach. Generate a structured session brief for today's practice.

Today: ${today}
Minutes for the items you plan: ${minMinutes}–${maxMinutes}${warmupNote}${goalNote}

Practice inventory:${opts.starting ? `\n(The player is starting fresh with an empty practice log. These are starter items: core concepts from the app's Foundations library and one suggested tune, none practiced yet. Plan a first session from them — technique first, then the tune — and say in why that it's a starting point.)` : ''}
${rows}
${previousSessionNote}

Rules:
1. Prioritize by need to decide WHICH items make today's session: lowest rating → longest gap since last practiced → fewest times practiced
2. Any item not practiced in 5+ days is neglected — include it regardless of rating
3. For technique items (scales, arpeggios, patterns, chord tones, intervals): add one variation: a single instruction of at most 12 words, read from the music stand. If the item lists "pattern today", the variation MUST use exactly that pattern, named at the start (e.g. "In 3rds: …") — never a different pattern; the app sets it so patterns progress from simple to complex. Items without a "pattern today" get a variation of your choice. The variation removes theory calculation from the user — e.g. "Start on the 3rd degree instead of root" or "Play it in {key}, then move the same shape up a whole step". NEVER name a specific key or note letter (no "F major", no "C–E–G") — the player reads ${horn().short} written pitch, which differs from concert pitch, so any named key or note would contradict the notation. Refer to today's key only as the literal token {key} (e.g. "{key} major", "{key} minor"), and to notes by scale/chord degree (root, 3rd, 5th, 7th). The same applies to the why field.
4. For repertoire items (songs, etudes, duets): no variation needed, isTechnique is false. If a tune item lists a "learning ladder" new step, end its why with that step and its recap, e.g. "Today: B section, Melody by ear, then a quick recap of A section, Roots" — the tune player opens on that step
5. Total minutes across the items you output must be ${minMinutes}–${maxMinutes}
6. why field: one sentence on why this item was SELECTED for today — its need (low rating, days since last practiced, rarely practiced, part of a goal). Do NOT say how to practice it: no techniques, exercises, keys, tempos or instructions in why — those belong only in variation.
7. Maximum ${opts.warmup ? 4 : 5} items. Never select warm-up, warm-down or cool-down items: the app schedules the warm-up itself, and sessions have no cool-down
8. weakestTopic: the topic with the lowest selfRating (use gap as tiebreaker)
9. ORDER the output items as a coherent practice session, not a priority-ranked list: technique items before repertoire, in priority order within each group. Priority from rule 1 decides which items get in and how much time they get — it does not decide their position in the sequence.
10. If today's selected items would be identical to "Last session's items" (same set, same order), that's a sign the plan has gone stale — deliberately introduce a visible change: swap in a different variation angle for at least one technique item, reorder it, or shift its time allocation. Describe the change in that item's variation (not in why — why only says why the item was selected).
11. key (technique items only): the CONCERT key to play today, written as one of C, Db, D, Eb, E, F, F#, G, Ab, A, Bb, B. If the topic already names a key, use that one. Otherwise pick a key yourself, and vary it from session to session so all keys get covered over time. The app writes out the notes from this key and replaces {key} in your text with the player's written-pitch key name, so the text and the notation always agree.

Output ONLY valid JSON — no markdown, no explanation, no code fences:
{
  "items": [
    {
      "notionId": "<id from inventory>",
      "topic": "<topic name>",
      "minutes": <number>,
      "why": "<one sentence>",
      "isTechnique": <true|false>,
      "variation": "<string, only if isTechnique is true>",
      "key": "<concert key, only if isTechnique is true — see rule 11>"
    }
  ],
  "totalMinutes": <number>,
  "weakestTopic": "<topic name>"
}`;
}

export function buildCoachPrompt(log: PracticeLogEntry[]): string {
  const rows = log
    .map(e => `| ${e.topic} | ${e.timesPracticed}x | ${e.totalMinutes} | ${e.lastPracticed} | ${e.selfRating}/5 | ${e.notes} |`)
    .join('\n');

  return `You are my personal jazz saxophone practice coach. Your job is to generate a focused daily practice plan based on my recent practice log.

### My Goals
- Practice every day (30–40 minutes minimum)
- Improve weak areas before reinforcing strong ones
- Build toward jazz improvisation — specifically ii-V-I progressions in all 12 keys
- Keep sessions fresh by mixing fundamentals, repertoire, and new material

### My Practice Log (last 7 days)

| Topic | Times Practiced | Total Minutes | Last Practiced | Self-Rating (1–5) | Notes |
|---|---|---|---|---|---|
${rows}

### Instructions
Using this log, generate today's practice plan. Follow these rules:
1. **Prioritize by need** — rank topics in this order:
   a. Lowest self-rating first
   b. If ratings tie, longest gap since last practiced wins
   c. If gap also ties, fewest times practiced wins
   Use total minutes as context: a low rating with high minutes ("shaky despite effort") needs a different approach than a low rating with low minutes ("just under-practiced") — note which it is.
2. **Suggest time allocation** — session should total 30–40 minutes
3. **Flag anything neglected** — if something hasn't been touched in 3+ days, call it out explicitly
4. **Suggest one YouTube search query** — relevant to the weakest area in today's plan, from jazz saxophone teaching channels
5. **Keep it simple** — a short list I can check off, not a lecture

### Output Format

**Today's Practice Plan**

Priority | Topic | Suggested Time | Why
--- | --- | --- | ---
[list here]

**Neglect Alert:**
[any topics not practiced in 3+ days]

**Recommended Video Search:**
[one search query + which channel to look on]

**One Thing to Watch:**
[any pattern you notice in my log worth flagging]`;
}
