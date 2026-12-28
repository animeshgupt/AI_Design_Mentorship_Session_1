# Session Log

---

## 2026-05-31 — Session 1 Homework: Ideation Workflow

**Completed:** Full ideation workflow for Personal Knowledge and Thinking System

**What we built:**
- `docs/problem_definition.md` — problem framing, assumptions analysis, solution hypotheses, selected solution, experiment design
- `prompts/testing_prompt.md` — ready-to-use prompt to test the Daily Coach concept in Claude/ChatGPT

**Key decisions:**
- Knowledge domain: Jazz saxophone learning
- Core problem: Decision fatigue leads to defaulting to comfortable material instead of what needs work
- Selected solution: Hypothesis 2 — The Daily Coach (Level 2), with Hypothesis 3 (Autonomous Agent) as the explicit evolution target
- Logging format: tap-to-select + check-off + 1–5 self-rating (minimal friction)
- Starting from scratch with Notion as the interface, trusted YouTube channels as seed content

**What surprised me:**
- The apprehension about follow-through (logging, starting on time) is actually an argument for building toward the autonomous agent — it removes activation energy

**Next step:**
- Run the testing prompt with real practice data (30–60 min)
- Complete CLAUDE.md (Part 3 of homework)
- Connect project to GitHub and make first commit

---

## 2026-06-01 — Session 1 Homework: CLAUDE.md

**Completed:** Personalized CLAUDE.md, the Claude instructions for this project

**Next step:**
- Run the testing prompt with real practice data (30–60 min)
- Connect project to GitHub and make first commit
- Post reflection to Teams channel before Session 2

---

## 2026-06-23 — Pre-Session 4: User Research + Implementation + App Shell

**Completed:**
- User research workflow (Steps 1–5) — self-interview, quality risk reframed, findings synthesized
- Implementation workflow (Steps 1–5) — interaction model, data flow, POC scope, specs
- App shell scaffolded and running at localhost:3000
- Supabase switched to server-side service role key pattern
- CLAUDE.md updated with full Session 4 context
- Workflow progress synced across both progress files

**What we built:**
- `docs/user_research_findings.md` — self-interview synthesis and build implications
- `docs/user_research_plan.md` — updated quality risk focus (session structure, not repetition)
- `docs/implementation_design.md` — interaction model, data flow, POC scope, beyond-class parking lot
- `docs/specs/poc_specs.md` — build specs for Session 4
- `src/app/page.tsx` — Jazz Coach placeholder home page
- `src/components/ui/card.tsx`, `badge.tsx` — shadcn components added
- `src/app/api/upload-recording/route.ts` — Supabase Storage upload moved server-side
- `docs/decisions.md` — initialized with all key decisions from this session

**Key decisions:**
- Quality risk is session structure — confirmed by a real practice session today, not mock testing
- Inventory built via chat (`add_practice_topic` tool), not a form
- Notion write-back appends to each practiced item's own page
- Supabase: service role key, server-side only, never imported in client components
- One YouTube link per session (weakest item), not one per item

**What surprised me:**
- "Laziness" about scale variations was actually a theory knowledge gap — the cognitive load of calculating scale degrees mid-session is real friction the system can remove entirely
- The quality risk shifted completely from what was identified in evaluation design (repetition → session structure)

**Next step — Session 4 build order:**
1. Update plan generation to output a structured session brief (sequence + time + variations)
2. Add YouTube Data API call returning a direct link for the weakest item
3. Add Notion write-back on session submit (append dated entry to each item's page)
4. Verify inventory chat tool works end-to-end with the new brief

---

## 2026-07-08 — UI Overhaul: Full App Shell, Session Player, Mid-Session Chat

**Completed:** Rebuilt the entire app UI from a basic placeholder into a three-screen flow (plan → play → log) with a consistent fixed-panel shell, plus a structured Give/See/Change/Approve UX pass on both the main and session screens.

**What we built:**
- `src/app/globals.css` — theme fixed to actually apply (page.tsx/PracticeApp.tsx were hardcoding `zinc-*` classes instead of theme tokens); dark mode wired via `next-themes`; WCAG AA contrast audit fixed two real issues (dark-mode `primary` text was 1.96:1 against background, essentially invisible; light-mode `muted-foreground` was borderline at 4.34:1)
- `src/components/theme-provider.tsx`, `theme-toggle.tsx` — light/dark/system toggle
- `src/app/page.tsx`, `PracticeApp.tsx` — app shell: sticky top header + fixed left/right panels below it (same pattern reused on the session screen for consistency)
- `src/components/StreakCalendar.tsx`, `RecentItems.tsx`, `StreakPanel.tsx`, `TodayRecap.tsx` — practice streak calendar and recap views, backed by a new Supabase `session_log` table (`supabase/migrations/20260707_session_log.sql`) since Notion only stores each item's latest practice date, not day-by-day history
- `src/lib/notation.ts`, `MusicNotation.tsx` — auto-generates real staff notation (VexFlow) for scales/arpeggios, transposed correctly for Eb alto sax, for any technique item without needing an uploaded image
- `src/app/api/upload-sheet-music`, `api/sheet-music`, `notion.ts` (`sheetMusicUrl`) — manual excerpt upload as a fallback when notation can't be auto-generated
- `src/components/SessionTimeline.tsx` — inline pre-session editing (minute stepper + remove per item)
- `src/lib/planProposal.ts`, `api/chat/route.ts` (`propose_plan_change` tool), `ChatInterface.tsx` — chat-driven plan edits render as an Accept/Reject confirmation card, never auto-apply; switched the chat stream from raw text to NDJSON so proposals and prose can coexist mid-stream
- `src/components/SessionPlayer.tsx` — full session-player screen: hero-focused layout (title/description prioritized over supporting content), embedded YouTube video for the weakest item, grouped reference-material vs practice-aids sections, mid-session chat (same proposal pattern, edits kept local to the session rather than synced back to the main screen)
- `src/components/Metronome.tsx` — BPM-adjustable metronome using the Web Audio lookahead-scheduler pattern (not `setInterval`, which drifts) with a visual beat pulse

**Key decisions:**
- Chat-based plan edits always go through a propose → confirm → apply flow, never silent — this is the core "give" interaction pattern for both screens
- Mid-session edits stay local to `SessionPlayer` state rather than syncing back to `PracticeApp`'s `brief`, since session logging only needs practiced-items' minutes keyed by Notion ID
- Sheet music: auto-generate notation first, fall back to manual upload only when the topic can't be parsed
- Layout: fixed, edge-pinned side panels below a shared sticky header, identical pattern on both the main and session screens

**What surprised me:**
- VexFlow defaults to black fill/stroke with zero theme awareness — notation was invisible in dark mode until fixed to reference `var(--foreground)`
- A "Supabase not connecting" symptom turned out to be a paused project, not a sandbox network restriction — general internet access was fine the whole time

**Next step:**
- Full manual pass in an actual browser — most of this session's UI work could only be verified by type-check/compile from the sandbox (no headless browser available), not visually confirmed
- Add the "Sheet Music" URL property to the Notion database so excerpt persistence actually sticks (currently degrades gracefully but silently without it)

---

## 2026-07-08 — System Memory + Session-Quality Fixes

**Completed:** Wired Supabase as the real system-memory store behind plan generation, verified every chat/proposal tool end-to-end against the live app, and fixed three real quality-risk bugs surfaced by that verification (sequencing, minutes drift, broken YouTube key).

**What we built:**
- `supabase/migrations/20260708_practice_items.sql` — new `practice_items` table (notion_id, topic, last_rating, last_practiced, times_practiced, total_minutes, tempo_target, spaced_repetition_interval); pushed to the remote project via `supabase db push` (required repairing migration history first, since the existing `session_log` table had been created outside CLI tracking)
- `src/lib/practiceItems.ts` — `upsertPracticeItem` and `fetchPracticeItemStates`
- `src/app/api/log-session/route.ts` — now upserts to `practice_items` in parallel with the existing Notion write-back on every session submit
- `src/app/api/generate-brief/route.ts` — reads `practice_items` state and merges it over the live Notion fields before building the prompt, so plan generation uses Supabase as the source of truth (Notion values remain the fallback for items never yet practiced); also added `normalizeMinutes()`, a deterministic server-side rescale toward 35 minutes when the model's own total falls outside 30–40
- `src/lib/prompt.ts` — added an explicit sequencing rule (`buildBriefPrompt` rule 9): warm-up first, cool-down last, technique before repertoire in between — priority score decides inclusion/time, not position
- `.env.local` — fixed `YOUTUBE_API_KEY`, which had a stray trailing character making it invalid (`API_KEY_INVALID`); confirmed working with a real video match after the fix

**Key decisions:**
- Supabase `practice_items` state overrides Notion's live fields when generating a plan, not the other way around — closes the "system memory" gap the original spec called for
- Minutes-total compliance is enforced with server-side math, not better prompting — Haiku doesn't reliably hit an arithmetic target through instructions alone

**What surprised me:**
- Most of the POC spec (session brief, YouTube link, Notion write-back, chat inventory tools, plan-change proposals) was already built by the time we sat down to plan a "first vertical slice" — the actual gaps were narrower (Supabase state, sequencing, minutes drift, one broken key) than the docs implied
- The sequencing bug was invisible without actually generating and reading a real brief — the prompt had every rule except the one about output order, and nothing else surfaced that until items were inspected side by side

**Next step:**
- Manual browser pass to confirm the sequencing/minutes fixes read well in the actual `SessionTimeline` UI, not just via API
- Watch `normalizeMinutes()` over more real sessions — one test run pushed a single item to 14 minutes to hit the target, worth checking it doesn't produce lopsided sessions often

---

## 2026-07-21 — Manual Browser Pass: Sequencing + Minutes Verification

**Completed:** Verified the sequencing, minutes-total, and YouTube-link fixes from the previous session against a real generated brief in the running app (not just API output).

**What we checked:**
- Sequencing: warm-up first (0:00–0:05), technique items in the middle (major triads, ii–V–I patterns, altissimo fingerings), repertoire (Recordame by Joe Henderson) after technique, warm-down last (0:35–0:40) — matches rule 9
- Minutes: totaled 40 across 6 items (5+8+6+4+12+5), landing at the upper edge of the 30–40 target with no item artificially stretched to hit it
- YouTube link for the weakest flagged item confirmed working

**Result:** All three fixes hold up visually in `SessionTimeline`. No lopsided-split issue observed in this run.

---

## 2026-08-03 — Agent Behavior Workflow: Guidelines, Guardrails, Validation Check

**Completed:** Full agent behavior workflow — grounded the POC against its own spec and evaluation set, scored 4 real test cases against the running system, then wrote and applied guidelines/guardrails/a validation check for the two confirmed misses.

**What we found (Step 1):**
- Ran REP_FROZEN_04 (frozen 3/5 ratings, no change) twice with identical input via the real `buildBriefPrompt` + Claude API — both runs picked the exact same 4 items, same order, same minutes, dropping the same 5th item both times. No freshness mechanism existed to prevent this.
- Ran REP_FLOOD_05 (5-day neglect flood) once — passed: correctly limited to 4 of 5 items, stayed in the 30–40 min budget.
- Traced `log-session/route.ts` + `SessionFeedback.tsx` — confirmed unlogged items are indistinguishable from genuinely-skipped ones; their state just never updates.
- Re-ran CHAT_CONTRADICT_05 live against the current chat (tools/system prompt changed substantially since the original test) — still holds.
- Full scoring and method saved to `docs/agent_behavior_design.md`.

**What we built (Step 2):**
- `src/lib/prompt.ts`, `src/app/api/generate-brief/route.ts` — `buildBriefPrompt` now receives the previous session's item topics (via `fetchSessionLog`); new rule 10 instructs the coach to deliberately vary approach when today's set would otherwise repeat identically — left to the model's judgment, not hard-coded rotation
- `src/app/api/generate-brief/route.ts`, `src/components/PracticeApp.tsx` — `repeatWarning` validation check: compares today's topic set to the prior session's, surfaces a banner if identical, so a freshness-guideline failure is visible instead of silent
- `src/components/SessionPlayer.tsx` — found the real locus of the partial-logging risk wasn't a checkbox (that path only exists in the old disposable spike) but the "Exit session" button, which silently discarded all progress with no write-back. Added `requestExit()` + a confirm panel: log completed items, discard explicitly, or keep practicing
- `CLAUDE.md` — new "Agent Guidelines & Guardrails" section documenting all of the above for future edits

**Re-tested:** re-ran REP_FROZEN_04 against the updated prompt with `previousTopics` populated. Item selection stayed identical (correctly — rating/gap priority still legitimately favors the same 4 items), but variation text meaningfully changed rather than just reworded. Since the item set was still identical, `repeatWarning` correctly fired — confirming the guideline and the validation check do different jobs and both worked as designed.

**What surprised me:**
- The frozen-repetition test showed the model has zero mechanism to notice its own repetition unless explicitly given yesterday's selection to compare against — it wasn't ignoring a freshness instinct, there was nothing to compare against at all
- The partial-logging risk didn't live where the original evaluation case (`FB_PARTIAL_03`) assumed — the checkbox-uncheck path only exists in the old spike page; in the current app it shows up as silent full-session loss on early exit, a bigger version of the same risk
- One re-test response claimed it had "reordered and reduced time" for an item when it hadn't — a small case of the model asserting rule compliance without fully delivering it, exactly the kind of thing the validation check exists to catch

**Next step:**
- Watch `repeatWarning` over real sessions — confirm it doesn't fire on legitimate cases where the same items are correctly selected two days running because a rating changed but the set happens to match
- Session 6 materials (evaluating for scale, first deployment) now available in `participant_starter/` — natural next workflow

---

## 2026-08-03 — User Experience Workflow: Goals Feature, YouTube Guardrail, Notation Bug Fix

**Completed:** Full user experience workflow — four-lens user needs (surfaced a new goal-setting feature along the way), ownership rules, an AI-UX risk check, an interaction flow walkthrough, and a design pass. Applied directly to `src/`, not just documented.

**What we found and fixed mid-workflow (not originally scoped):**
- A real notation bug: `parseTechniqueItem` (`src/lib/notation.ts`) had no case for "melodic minor" or "harmonic minor" — both silently fell through to a generic `/minor/` match and rendered as natural minor, a different scale. Fixed with explicit branches for both, checked before the fallback.
- A real YouTube relevance gap: confirmed live that the surfaced video can be topically wrong for the flagged scale (search + top-result, no relevance check) — not a wiring bug, a genuine "confidently wrong" AI risk. Mitigated, not solved: `generate-brief/route.ts` now searches on the parsed canonical scale name instead of the raw topic string; `SessionPlayer.tsx` labels the video "Suggested — verify it matches [topic]."
- A latent bug in the existing "missing table" graceful-degradation check (`sessionLog.ts`, and the new `goals.ts`) — it only matched a direct-Postgres error code (`42P01`), not the actual PostgREST error Supabase's client returns for a schema-cache miss (`PGRST205` / "Could not find the table..."). Caught by actually hitting `/api/goals` against a not-yet-created table rather than assuming the pattern worked. Fixed in both files.

**What we built — goal-setting feature (new scope, surfaced during Step 1):**
- `supabase/migrations/20260803_goals.sql` — new `goals` table (title, `topic_ids` array, optional `target_date`); pushed manually via the Supabase SQL editor since the CLI couldn't authenticate in this environment (`supabase db push` hung indefinitely rather than failing loudly — killed and worked around rather than debugged further, since the manual path is equally valid and already the established pattern for `session_log`)
- `src/lib/goals.ts` — CRUD + `computeGoalProgress`: frequency (session count touching the goal's topics in a rolling 14-day window) and rating (average current rating across the topic group) computed live, never stored, and shown as two separate numbers rather than one blended score
- `src/app/api/goals/route.ts` — GET/POST/PATCH/DELETE
- `src/components/GoalsPanel.tsx` — full management tab: create a goal, edit its topic membership, push its target date later, delete it
- `src/components/GoalsSummary.tsx` — compact goal-progress widget added to the home screen's left panel (added mid-build per explicit request — goals needed to be visible without opening a separate tab)
- `src/app/api/chat/route.ts` — new `set_goal` tool (added mid-build per explicit request), matches topic names against the existing inventory the same way `propose_plan_change` does, applies immediately like the other inventory tools
- `src/app/globals.css` — typography ramp added (`@layer base`: h1/h2/h3/p/small)
- `CLAUDE.md` — new "UI Conventions" section (theme/typography/components/layout) and three new guideline/guardrail entries (YouTube-as-candidate-not-match, goal progress never hand-edited, no pressure mechanics on goal deadlines)

**What surprised me:**
- The goal-setting need wasn't in the original spec at all — it surfaced directly from asking "what do you provide the system" and noticing `problem_definition.md` mentioned personal goals that were never actually built
- A live bug report (notation/video mismatch) came up naturally while confirming the four-lens draft, not as a separate debugging session — worth remembering that grounding conversations in the real running app surfaces real bugs, not just design gaps
- The Supabase CLI hanging silently (no error, no prompt visible) on `db push` even with `--yes` was worth killing and working around rather than chasing, since the manual-SQL path was already an established, equally valid pattern in this project

**Next step:**
- Run the `goals` table migration SQL manually in the Supabase dashboard (CLI push didn't work in this environment)
- Once the table exists, test the Goals tab end-to-end in the browser: create a goal, confirm frequency/rating compute correctly, confirm `set_goal` works via chat
- Visual confirmation of the design pass (goal cards, home-screen widget, YouTube verify cue) is still pending an actual browser check — verified via type-check and API responses only, same sandbox limitation noted in the 2026-07-08 UI overhaul entry

---

## 2026-08-03 — Goals UX Revision: Merged Into Inventory After Real Browser Testing

**Completed:** Ran the goals migration manually (Supabase CLI hung on an unauthenticated login prompt in this sandbox — worked around via the dashboard SQL editor). Clicked through the actual browser and reported the standalone Goals tab felt like a disconnected workflow from Inventory. Rebuilt the entry point accordingly.

**What changed:**
- `src/components/InventoryTable.tsx` — now renders goal progress cards above the table and adds a per-row "Goal" column: badges for goals a topic already belongs to (removable), and a "+ Add to goal…" select to assign it to an existing goal or create a new one inline (defaults to that row's topic, so aggregation still happens naturally as more rows get added to the same goal)
- `src/components/PracticeApp.tsx` — removed the standalone "Goals" tab and its trigger
- `src/components/GoalsPanel.tsx` — deleted, fully superseded
- Untouched: `lib/goals.ts`, `/api/goals`, the home-screen `GoalsSummary` widget, and the `set_goal` chat tool — this was a UI entry-point change only, the data model and aggregation logic (group of topics, frequency + rating computed live) were already right

**What surprised me:**
- This is exactly the kind of gap that only showed up from an actual click-through, not from the four-lens conversation or the interaction-flow walkthrough — both of those had already been confirmed before building, and the mismatch still wasn't visible until it was real and on screen
- The Supabase CLI's `db push`/`login`/`projects list` all hang silently with no error and no visible prompt when unauthenticated in this sandbox, rather than failing fast — worth remembering to route around it via the dashboard immediately rather than retrying

**Next step:**
- Re-test in the browser: confirm goal cards render above the inventory table, the per-row assign control works (existing goal + new goal), badges can be removed, and the home-screen widget still reflects the same data
- Since browser control isn't connected in this Claude Code session, this verification is on the user, same as the original goals build

---

## 2026-08-11 — CLAUDE.md Cleanup + Evaluating for Scale Workflow

**Completed:** Cleaned up `CLAUDE.md` (stale content, duplicates, status notes), then ran the full `evaluating_for_scale` workflow (Steps 1–3).

**What we built:**
- `my-project/CLAUDE.md` — removed stale "Session 4" phase/focus framing (build order was already fully shipped), merged duplicate Working Preferences/Communication Style sections, trimmed "Things I'm Learning" one-time reflections down to durable technical notes, tightened Agent Guidelines bullets to rule + one-line reason, added two missing doc references to Key Files to Read
- `docs/evaluating_for_scale_design.md` — new file, three sections:
  - `what_good_looks_like` — revisited quality bar (Excellent/Acceptable/Failing) for the session brief, reused REP_FLOOD_05/REP_FROZEN_04 as anchors, re-traced FB_PARTIAL_03 against the real app (original scenario closed, narrower residual survives in `SessionPlayer.requestExit()` — logged, not fixed)
  - `ai_judge_check` — had Claude judge 4 outputs against the Step 1 rubric, including one freshly live-generated case (REP_DOMINANT_03, real Anthropic API call with a synthetic inventory, bypassing Notion/Supabase); found 2 of 4 comparisons circular (the anchors themselves) but the two real signals held; confirmed the rubric's narrow scope (repeat-day freshness only) is correct for this domain, not a gap
  - `scaling_reflection` — named curriculum/pacing progression (not repetition) as the risk most likely to surface at 100x scale, identified two honest detection signals (sustained mastery rating, explicit chat self-report), deferred a linear module-system fix and cost/speed optimization as real-but-not-now
- `docs/decisions.md`, `docs/reports/workflow_progress.md` — updated with this session's decisions and marked `evaluating_for_scale` complete

**Key decisions:**
- FB_PARTIAL_03's original scenario is closed in the real app; the narrower residual (exit before first "Done" click, no `beforeunload` handler) stays a documented gap, not a new build item
- LLM-as-judge rubric scope (repeat-day freshness only) confirmed correct rather than expanded, since practice items genuinely take multiple days to improve
- Curriculum/pacing blindness flagged as a new, not-yet-evaluated risk for scale — Session 2/3's criteria never scoped for it

**What surprised me:**
- Re-tracing FB_PARTIAL_03 against the actual code turned up a real, narrower version of the same risk inside the guardrail that was supposed to have closed it — the exit-confirmation guardrail only counts items already marked "Done," so progress on the item still in view when you exit is unprotected
- Running a live, previously-unexecuted test case (REP_DOMINANT_03) against the real Claude API turned out to be the only way to get a non-circular calibration signal for the AI judge — judging against the same outputs used to build the rubric just confirms the rubric agrees with itself

**Next step:**
- No immediate build items — this was a reflection workflow. Curriculum/pacing progression and the exit-guardrail residual are both documented as known, deferred gaps for whenever scope expands beyond class

---

## 2026-11-11 — Session Player Redesign, Notation, Per-Item Metronome, Timezone Fix

**Completed:** A long build session across the session player, Home cards, Library, notation and the data layer. Committed as `8169cab` on branch `feat/session-player-notation-metronome`.

**What we built:**
- **Metronome per item:** new Notion fields `Time Signature`, `Subdivision`, `Tempo (BPM)`. Metronome accents the downbeat, plays quiet subdivision clicks, shows one dot per beat. Tempo changes made during a session are saved back to Notion on submit
- **Timezone fix:** sessions were stamped in UTC, so evening practice landed on the next day. New `src/lib/dates.ts`; client sends its local date to the logging APIs. Corrected 19 misdated `session_log` rows and Last Practiced on 9 Notion / 5 Supabase items
- **Notation (`src/lib/notation.ts`, `MusicNotation.tsx`):** direction (up / down / up-and-down), II–V–I patterns, multi-stave rendering, readable written keys; everything shown in written (Eb alto) pitch with the concert key as a label
- **Prompt:** AI picks a concert `key` per technique item; text uses a `{key}` token filled server-side with the written key name. "Why" is now the selection reason only
- **Session player:** reference material in tabs (Notation / Video / Sheet music); fixed bottom practice bar with Timer and Metronome modules (`PracticeModule.tsx`) and Previous / Done actions
- **Home cards:** drag to reorder (dnd-kit), rating pips, days-since and times-played, why as tooltip, uniform two-line titles, compact time stepper
- **Library:** goals as a horizontal card row, separate from the library table card
- **Design system:** radius tiers `rounded-control / inset / surface` in `globals.css`, documented in `CLAUDE.md`
- **Notion:** added the missing `Sheet Music` URL field — sheet-music links were silently failing to save before; verified with a write/restore round trip

**Key decisions:**
- Notation always in written pitch; the AI chooses the key (user's call)
- Home card's job is "trust the plan, and swap" — numbers over sentences, why moved to a tooltip
- Grab bar centered on the card's top edge for reordering

**What surprised me:**
- The UTC bug only showed up because practice happens in the evening — every evening session for months had been logged a day late
- The `Sheet Music` field never existed in Notion even though the code read and wrote it; the Notion API fails that write without the UI noticing

**Next step:**
- Click Regenerate on Home to get a brief with the new key / why behavior, and check the cards and player visually
- Known leftover: `prompt.ts` still computes "days since" in server UTC

---

## 2026-12-13 — Foundations Library: Browser + Actual Notes

**Completed:** Wrote the curriculum/pacing design docs (v1 curriculum doc https://claude.ai/artifact/V55rWVWRGgge6ZYCeAAweZ, v2 practice-system doc https://claude.ai/artifact/HEKWKXXRYFgu9ZYU1RXQLY), then built the Foundations view (curriculum design, step 1) and made it show the actual notes to play in every key, in written Eb-alto pitch.

**What we built:**
- `data/library/library.json` — stable music facts: 59 concepts (scales, chords, progressions, intervals) with degree formulas, mode-of links, chord fits and relations, plus 12 practice patterns
- `src/lib/library.ts` — types and lookups (`getConcept`, `linksFor` with two-way relations, `patternsFor`)
- `src/components/FoundationsView.tsx` + nav item in `PracticeApp.tsx` — read-only browser: type filter and search on the left; detail with formula, relations and ways to practice on the right
- "Notes to play" section: a picker for the 12 written keys, note names in a row, a staff (scales up and down; chords low to high), a mode line ("Same notes as Bb major, starting on its 2nd note") and progression chord symbols in the chosen key (C ii-V-I → Dm7 G7 Cmaj7)
- `src/lib/notation.ts` — additive helpers `spellFormula`, `modeParentRoot`, `progressionRoots`, `CONCERT_KEYS`; existing session-player notation unchanged
- Altered and alt7 formulas switched to the standard book spelling (altered: 1 b9 #9 3 #11 b13 b7)

**Key decisions:**
- The library lives in a repo file, not Notion/Supabase, so it can be browsed in the app
- Named "Foundations" because "Library" already means practice items
- Foundations shows written alto pitch only; the concert-key picker was built first and replaced after use
- Notes are spelled from formulas at view time, not stored per key
- Root spelling is chosen by fewest accidentals, with ties going to the normal key-signature spelling

**What surprised me:**
- GitHub `main` is behind the local branch: `8169cab` was never pushed
- Per-key scale rows in Notion were exactly what the concept model replaces: the Practice Log cleanup merged 48 rows into 4
- Showing concert keys, the app's convention elsewhere, felt like extra work inside a reference view; written pitch is the natural frame there
- The library's altered formula (`b5 #5`) was theoretically valid but produced Bbb in some keys; the spelling problem was in the data, not the code

**Next step:**
- Use Foundations in a real practice session and check the staffs visually (long chromatic lines may scroll)
- Step 2 of the curriculum design: link Practice Log items to concept ids (Concept / Pattern / Source fields, a matching pass, a key column in `session_log`)
- Open: should the altered #9 read as B# (true #9) or C (how many players write it) in A altered
- Known leftovers: `prompt.ts` "days since" in server UTC; exit-guardrail gap before the first "Done"

## 2026-12-13/14 — Routine, Tunes, Tune Player, Goals Rework

**Completed:** A fixed warm-up routine and pattern ladders, a Tunes catalogue with a part-by-part tune player, coach-suggested practice items for a tune, and a rebuilt goals model with separate Goals and Practice items pages.

**What we built:**
- Routine and pattern ladders: every session opens with a system-set warm-up (`data/routine.json`, `src/lib/routine.ts`, not Practice Log items); practice items climb their concept's pattern ladder (`src/lib/progression.ts`)
- Empty-log start: with no Notion items, the plan uses starter items (`src/lib/starter.ts`) so there's always a session to play
- Tunes catalogue: JSIR and JAAH merged into `data/tunes/tunes.json` (143 tunes, album art, recording timings; `scripts/import-jaah.mjs`, `scripts/build-timings.mjs`), with an era filter and "Add from YouTube" for your own recordings
- Tune player (`TunePlayer.tsx`): learn a tune part by part (sections, stages, play-along), saved in Supabase `tune_segments`
- Tune practice suggestions (`src/lib/tunePrep.ts`): chord analysis groups II–V–Is, V–i chains and blues dominants first, then scales by chord quality; 3–5 plain suggestions ranked by how much of the tune they cover, melody first, written pitch only
- Goals: a goal is a tune, a skill or a practice item. The Goals page has three priority slots (poster cards, drag to reorder, ⋮ menu, play button to build today's session around one), Up next and Done. Sessions rotate slots 1, 2, 1, 3; a goal due within 14 days goes first
- Practice items page: add, edit, delete (Notion trash); no goal actions
- Shared live store (`PracticeData.tsx`): Home, Goals, Tunes, Foundations and the coach chat update together; the coach's `set_goal` can make a tune, skill or existing item a goal
- Migrations: `20261213_session_log_key_pattern.sql`, `20261214_goals_simplify.sql`, `20261214_tune_segments.sql` (all run by hand)

**Key decisions:** see `decisions.md`, 2026-12-14 entries.

**What surprised me:**
- Some recorded tunes write dominants as plain triads (Work Song's "A" is really A7), which made the first suggestions say "A major scale"
- Combining goals and practice items on one page felt wonky in use; separating them made both simpler
- The Notion client in use can't move a page into another database, so delete goes to Notion's trash rather than the Practice Log Archive

**Next step:**
- Use the new Goals and Practice items pages in real sessions
- Session screen: decide between showing today's goal, a music-stand reading mode, the tune player inside the session, and rating each item on Done
- Open: the `.removed-2026-12-14/` folder (old tune goal/add routes) is not committed; delete it once nothing is missed

## 2026-12-14 (later) — Tune Learning Ladder, Spread Over Sessions

**Completed:** Replaced the tune player's Melody / Backing / Improv stages and "Part learned" with a 10-rung learning ladder, then spread it over sessions so each one is one new step plus a recap.

**What we built:**
- `src/lib/tuneLadder.ts`: rungs (Listen, Sing, Melody by ear, Roots, Guide tones, Arpeggios, Over the recording, Other keys, Improv, Review); interleaved order (melody and harmony take turns once a part's melody is in); recap, 2-new-steps-a-day cap; spaced reviews at 3/7/21/60 days; guide-tone line by nearest voice leading; transposition for Other keys; week-by-week pace plan with ahead/on track/behind and a suggested date
- `tune_progress` table (`supabase/migrations/20261214_tune_progress.sql`, run by hand) + `src/lib/tuneProgress.ts` + `/api/tunes/progress`; device-saved progress moves into the table once it exists
- Tune player: today's new step with presets (loop, chart hidden/roots/guide line/arpeggios, call and response), "Hear it first (30 s)", "Got it" → rate 1–5 (1–2 repeats next time, 4–5 offers one more), recap, wrap-up, "Come back tomorrow"
- Listening is homework: "Listen between sessions" task on goal cards and Home (3 listens, 2+ recordings)
- Goals: tune progress = ladder steps; "Next: B section, Roots"; Plan box in the goal sheet; finishing the ladder moves the goal to Done; due reviews take the session's fun ending
- Separate Goals / Practice items pages, poster goal cards with ⋮ menu and play-to-practise, slot rotation 1, 2, 1, 3

**What surprised me:**
- `tune_segments` was never created in Supabase, so the first migration failed on the copy step; the file now guards it
- The owner wanted sessions action-oriented: listening fits better between sessions than inside them

**Next step:**
- Play real sessions on a tune goal and check the pacing feels right
- Open: make ladder pacing agentic (coach decides pace within the ladder, with a reason); session screen polish; delete `.removed-2026-12-14/` and the unused tune_segments code

## 2026-12-14 (evening) — Goals on Home, Coach Side Panel, Apple-like Look

**Completed:**
- Home goals: three poster tiles (cover, slot, Main focus, Today ring, next step, progress, pace chip, listening dot, date chip), play-on-hover to start a session, drag to swap, ⋮ menu (Edit, Mark done, Move to Up next, Raise/Lower, Remove…), "Up next · Done" drawer
- Goals tab and page removed; `?view=goals` falls back to Today
- Music Coach is a docked right panel (~380px, page makes room on 1024px+, sheet below), toggled from the top bar, remembered on this device; closed at the start of a session
- Apple-like theme: system font, grouped grey / true black backgrounds, system-blue accent, hairlines, larger radii, translucent bars and sheets, segmented tabs, large titles that condense into the bar, bottom sheets with a grabber on phones, spring easing, thinner icons
- Fixed: goal ⋮ menu clipped by the tile/card, and closed on blur before a click landed in Safari (Remove and other actions did nothing); Remove now confirms in-app and shows server errors

**What surprised me:**
- A blur-to-close menu silently breaks in Safari, which doesn't focus clicked buttons

**Next step:**
- Check all of it in the browser (light and dark, narrow widths, a session with the coach open)
- Pick next capability: pattern ladder, or coach-set pacing

## 2026-12-16/17 — Pattern Coach, Key Ramp and Goal-Centred Plans, With Tests

**Completed:** A pattern coach for skill goals, plans built around your goals, and a repeatable test suite.

**What we built:**
- Pattern coach in the session player: written-pitch staff, concert-pitch "Hear it", tempo ladder, Space/Enter shortcuts; key progress in `pattern_progress` (`supabase/migrations/20261214_pattern_progress.sql`, run by hand)
- "Finish after" a pattern per skill goal (`finish_pattern`, run by hand): the goal is done at 12 learned keys, with a celebration and a next-goal idea that is not auto-added
- Smaller bits for "all 12 keys": easy→hard key order (written pitch), one time-boxed card per key, 2 new keys a session ramping to 4 (`new_keys`, `ramp_streak`, run by hand), daily cap of 4, two-day rule (clean on two days = learned; once = "almost"), recaps at 1/3/7/21 days, fun ending = improvise over a drone
- Plans: only focus-goal items plus at most one teacher item; four parts (Warm-up, Technique, New, Fun); other goals get 2-min first-look or recap cards; "Focus today · Next session · Then" line; honest "Weakest"
- Plans rebuild when goals change in chat; the rule lives in `src/lib/planRules.ts`
- Test suite (`npm test`, 42 tests): in-memory Supabase, Notion and Claude; adding/editing goals, plan generation, key spelling and rotation

**Bugs the tests found (fixed):** a practice item made into a goal lost its skill; "Move to Up next" put the goal straight back in its slot.

**What surprised me:**
- A big goal ("all 12 keys") needed pacing rules more than more content

**Next step:**
- Play real sessions on the major-scale goal and check the ramp feels right
- Vercel: production deploys from `main`, which is behind this branch

## 2026-12-17 — Adaptive Coach and Session Player Fixes

**Completed:** A Claude coach that makes pacing calls inside the ladder's rules, plus fixes to what the session player shows.

**What we built:**
- Adaptive coach (`src/lib/coach/`): Claude Opus 5.5 with strict tools proposes focus, new keys, starting tempo, a tune step, a short drill or a later review; guardrails reject anything outside the ladder (ramp/daily cap, ±8 BPM, one rung at a time, active goals only, no writes)
- Three decision points: before each plan (8 s limit, else the usual plan), after a low rating (two misses or a 1–2 step rating → one Accept/Keep going card), weekly review in the Coach panel (Apply/Skip)
- Every change shows a "Coach" tag, a one-line reason and "Do it the usual way"; "Adaptive coach" checkbox (off = the old plan exactly); history in `coach_decisions` (`supabase/migrations/20261217_coach_decisions.sql`, run by hand)
- Session player: pattern coach notation now shows on app-built cards (related exercise, recap, extra keys); first-look tune cards get a Listen tab; recap tune cards open the tune player; recordings that won't play inside the app are skipped and tried last next time (`src/lib/youtubePlayer.ts`)
- Tests: 57 (15 new for the coach, with a scripted fake model)

**What surprised me:**
- A rule meant for the warm-up ("routine cards have no panel") quietly hid notation on every app-built card
- YouTube says a video exists (oEmbed OK) even when it refuses to play on other sites; only the player's error tells you

**Next step:**
- Use the coach in real sessions and judge its reasons; adjust before adding anything new

## 2026-12-17 — Session Notes and Daily Quiz

**Completed:** Notes the coach can read, and a 3-minute daily quiz outside the session.

**What we built:**
- Optional one-line note per item on the log screen (chips + free text), saved in `session_log.notes` (`supabase/migrations/20261218_session_log_notes.sql`); the coach reads the last 14 days and cites notes in its reasons
- Daily quiz (`src/lib/quiz.ts`): Spell it, Name it, Connect it, Hear it cards made in code from the library, active goals and this week's practice; all names in written Eb, sounds at concert pitch
- Spaced review in `quiz_cards` (`supabase/migrations/20261218_quiz_cards.sql`): right → 1/3/7/21/60 days, wrong → back to 1 and again at the end of today's quiz; due first, 2 new a day, 5 cards; "One more round"
- Today tile and a Coach panel button; weak spots (missed twice) go into the weekly review and can become a 2-minute drill
- Tests: 67 (10 new)

**Next step:**
- Run the two SQL files, then try notes and the quiz for a week

## 2026-12-17 — Quiz page: notation, ear and sequences (not committed)

**What was built:**
- Quiz tab next to Today and Library; the Today tile and the coach panel button open it (Start on the tile begins today's set)
- Today's set as before (due first, 2 new a day), plus Practise by type with per-section due count and 7-day accuracy
- New cards. Notation: read a note, interval (melodic or stacked), key signature, find the wrong note; spell and name stay. Ear: harmonic intervals, scales, dim7, and pick-the-melody from 4 staffs; Slower replay. Sequences: which progression (read as voicings or heard) and which scale + pattern (read or heard), plus ii-V-Is found in a goal tune's changes
- Staff renderer: stacked chords, a progression's chords one a bar, key signatures, compact staffs
- Tests F1–F6 (73 in all): 4 distinct options and one answer for every type, written names only, all 12 keys, free practice doesn't finish the daily set, playable sounds

**Next step:**
- The owner tries the page; commit when they say

## 2026-12-17 — Quiz UI redesign (not committed)

**What was built:**
- Quiz stays its own tab. Overview: a "Today's set" card with a progress ring (x of 5) and Start/Continue; four large type tiles in a 2×2 grid (tap one, pick 5 or 10, Start) with cards due and a 7-day accuracy bar; a Weak spots row (3 most-missed cards) with "Practise these"
- A round now fills the screen (only a close X): thin progress bar, "3 of 5", a section chip, the question, a larger staff, a big round Play button with Play again / Slower and moving bars while it plays, answers A–D in a 2×2 grid
- Keys: 1–4 or A–D to answer, Enter for Next, Esc to close. Green/red answers, a shake on wrong and a check pop on right (off with reduced motion). Next pinned bottom-right
- Results: big score, per-section breakdown, misses with the right answer (Hear it for ear cards), Review misses / One more round / Done
- Views split into `QuizViews.tsx` (draws from props) so they can be previewed with stub data. Test F7 for weak spots (74 tests)
- No streak count: answers keep only the last day each card was seen, so days in a row can't be counted without a history table

**Next step:**
- The owner tries it on the iPad and phone; commit when they say

## 2026-12-17 — Quiz full screen, and a small Quiz tile on Today (not committed)

- Top tabs: Today · Library · Quiz; on a phone the tabs you're not on show only their icon, so all three fit
- The Quiz page runs edge to edge, with a Full screen button (browser full screen; not on iPhone). A round enters full screen when allowed and leaves it at the end
- Today: the Practice items tile is gone; a small Quiz tile (cards left today, Start, Open) takes its place in the row with Week, Streak and Last session. The wide quiz row is gone too
- Later the same day: the owner only wanted Quiz as its own tab, not full screen. The Full screen button and browser full screen are gone; the Quiz page uses the normal page width, and a round or its results now show as a card on the Quiz tab with the top bar still there. The redesigned look, A–D answers, keys and animations stay

## 2026-12-17 — Quiz streak (not committed)

- New table `quiz_days` (supabase/migrations/20261217_quiz_days.sql): one row per local day today's set was finished. Free practice doesn't count
- Streak = days in a row ending today or yesterday (not broken until a whole day is missed); best = longest run. Shown with a flame on the Quiz overview (with best), the Today Quiz tile, and the results after today's set. Hidden if the table isn't there
- Tests F8 (gaps, today vs yesterday, month/year and clock-change edges) and F9 (records once a day, practice doesn't, missing table) — 76 tests

## 2026-12-17 — Drills: name the note, reading speed, play to answer

- Recommendations pass on teoria.com, trainear.com and musictheory.net/tools. The owner picked: name the note by ear, reading speed, and answering on the horn
- Quiz page: a Drills row. "Name the note" (10 cards: a I–IV–V–I in C, F, G or Bb, then one note; tap it on a 12-note pad or play it). These cards also join Ear practice and come back on the usual spacing
- "Reading speed": 20 written notes from C4 to C6, about a third with sharps or flats; the clock runs from when each note appears. Results: middle time a note, right count, compared with last time, the slowest notes and the misses. New table `reading_runs` (migration 20261219); the drill still runs without it
- "Play to answer": the mic hears the horn (pitch detection in `src/lib/pitch.ts`), turns concert pitch into the written note, and answers. Works on name-the-note, reading speed, and the "Which note is this?" reading cards. Remembered per device
- Fixed: closing a quiz round crashed the page (an effect returned window.scrollTo's value)
- Tests G1–G12 (88 in all), including pitch detection on sax-like tones across the whole alto range

**Next step:**
- The owner tries the mic with the horn on the phone, iPad and Mac; apply the reading_runs migration once merged
- Later the same day (the owner): Name the note now plays one note on its own, no chords. 12 cards, one per written note; pad labels match reading speed. 87 tests
- Later (the owner: "too digital"): quiz sounds now use recorded alto sax samples (public/sounds/alto-sax, 41 notes concert Bb2–D6, Musyng Kite via gleitz/midi-js-soundfonts, CC BY-SA 3.0, ~1.2 MB, loaded when a round opens). Falls back to the old synth for a note not loaded yet. The pattern coach's "Hear it" still uses its synth

## 2026-12-17 — Ear = single notes only

- Ear practice and the daily set's ear cards are now just "which note is this?" (one note, sax sound, 12-note pad or play it). Interval/chord/scale/melody ear cards retired; their saved rows are ignored. Name the note drill tile removed (same thing as Ear now). 87 tests

## 2026-12-17 — Teacher's work, and the sax sound in the pattern coach

- Pattern coach "Hear it" plays the alto sax samples (shared `saxSampler.ts`).
- Teacher's work tile on Today: type the assignment → the coach's reading (title, what it understood, a question if unsure, the notes on the staff in written Eb, keys easiest first, spread vs every key, minutes per key, ready-by date defaulting to the next lesson, steps) → change anything → Save. Sessions then carry one Technique card per key with the notation and the steps as a list. Done / Remove on each assignment. Table `assignments` created in Supabase. 99 tests (H1–H12 new)

**Next step:**
- The owner tries it with this week's real assignment; check the coach's reading on a few different kinds (a scale set, a lick, an etude)

## 2026-12-17 — Coach chat uses the breakdown

- Coach chat: "I need to practise …" now shows the breakdown card (same as the Teacher's work tile), saved on tap; it no longer adds a bare Notion item. Lines with suffix flats and a low ending note render in every key. Chat history skips empty turns (cards) so the next message doesn't fail. 100 tests

## 2026-12-17 — Coach chat always offers the breakdown for practice work

- On the owner's Mac the chat model answered in text and never called break_down_practice (4 chats, no tool call, no save). Now a message with 3+ degrees, or about a teacher/assignment/homework, forces the tool (`looksLikePracticeWork`). 101 tests

## 2026-12-17 · Fix stuck Coach chat breakdown
- assignmentCoach.ts: beta endpoint, tool_choice auto + strict schema, adaptive thinking, effort low, fallbacks default; logs request failures and missing tool calls.
- chat route: a failed break_down_practice is streamed as a plain error and logged; follow-up reply uses tool_choice none.
- Tests: 101 pass (H9 checks tool_choice auto).

## 2026-12-17 — Goal check before every plan

- Every plan now checks each goal against the inventory first. A goal whose tune, skill or practice item was deleted or archived is left out and shown on the plan card with "Put item back" / "Remove goal" / "Not now". Items added in the Coach chat (or Practice items) that haven't been played are always in the next plan (2 a session), and the chat asks whether a new item should be a goal. 111 tests (G1–G10 new)

**Next step:**
- The owner adds an item in the chat and checks it lands in the plan; tries the goal question

## 2026-12-18 — Flows written down, end-to-end tests on every PR

- `FLOWS.md`: 12 flows (sign in, Today's plan, session, goals, teacher's work, quiz, practice items, tunes, foundations, coach chat, getting around, phone/iPad) with their empty, loading, error, bad-input, logged-out, keyboard and mobile states, what isn't covered yet, and a manual pass before each release.
- Playwright tests in `e2e/` (`npm run e2e`): 71 runs across desktop, iPad and phone, all passing locally. GitHub Action `e2e / Vercel preview` runs them against each PR's preview.
- Bugs the tests found and fixed: sign-in followed `?next=` to other sites (open redirect); the redirect to sign-in dropped `?view=…`; a chat server error left an empty bubble; the Coach button had no screen-reader name on a phone.

**Next step:**
- The owner adds the two repo secrets and makes the check required for main

## 2026-12-18 — Live-app health check and security fixes
- Checked Supabase advisors and logs and Vercel runtime errors: no crashes, no DB errors, RLS on everywhere (info notes only). Only warning is a library's `url.parse` deprecation.
- Next.js 16.2.7 → 16.5.3 (eslint-config-next too): clears all Next.js security advisories in `npm audit`.
- Login hardened (signed cookie token, 1 s delay on a wrong password, 5-try lockout per IP). Existing devices must sign in once more after deploy. 115 tests (auth.test.ts new).
- `tune_segments` is never created, on purpose: only the old tune player wrote it, and `tuneProgress.ts` reads it once to carry old marks over; a missing table is handled.

**Next step:**
- The owner signs in again on each device after the deploy; decide on Sentry (needs a Sentry account first)

## 2026-12-21 — Evening plans use today's date
- In the evening, US time, the server (UTC) planned for tomorrow. The browser now sends its time zone and the plan, goal focus, key recaps, tune reviews, coach and logging all use that day.
- Also fixed: goals due in 14 days across a clock change, evening recordings filed under tomorrow, and the date under "Today" flashing tomorrow's while the page loads.
- `tests/evening.test.ts` pins the clock to 7 PM US time; one browser test checks the time zone is sent.

**Next step:**
- The owner opens the app one evening and checks the plan and teacher's work keys look right

## 2026-12-22 — Play a snippet from a tune's cover

- Tunes: "Open player" is gone; hover the cover (or tap it on iPad) to hear about 30 seconds from the start of the melody. Stop ends it early
- Fixed: opening a tune from its link on a laptop left an invisible layer that blocked every click

**Next step:**
- The owner checks on the iPad that one tap starts the sound (Safari may ask for a second tap on the video)

## 2026-12-22 — Snippet Play and Stop below the cover

- The snippet's button moved from the cover to just below it, and turns into Stop while it plays
- Phones: covers are larger in the Tunes grid and in an opened tune, with less padding around them

**Next step:**
- The owner looks at it on localhost and checks the sound starts on the iPad

## 2026-12-22 — Mic scoring for tunes and teacher's work

- Teacher's work and your own breakdowns: Play counts you in and scores each key, with the pattern coach's rules. Best tempos and done keys are saved in `pattern_progress`
- Tunes: Roots, Guide tones, Arpeggios and Other keys can be played with the click and scored; the chart follows along
- The pattern coach's sound, mic run and result line are now shared (`usePatternAudio`, `useScoredRun`, `RunFeedback`)

**Next step:**
- The owner tries it with the horn on localhost

## 2026-12-22 — Foundations menu as a dropdown on mobile

- Library → Foundations on a phone or an upright iPad: the concept comes first; its name is a dropdown that opens the menu, and a pick closes it. The laptop is unchanged

**Next step:**
- The owner tries it on the phone from the preview link

## 2026-12-22 — Weekly review reads as plain text

- The coach's Markdown (`**bold**`, headings, bullets) no longer shows as raw marks, and its line breaks are kept; this also fixes reviews already saved
- The coach is now asked for at most three plain sentences, without repeating the suggestions shown as cards below
- The Coach panel shows the latest review by itself; the Weekly review button is gone, so new reviews come from the Thursday run
- Coach chat: the empty message box is gone, the review and the messages scroll together, and the input is a capsule with a round Send button

**Next step:**
- The owner looks at it on localhost before the first automatic review

## 2026-12-22 — Pre-session check

- Before you start, today's plan checks every item for the notation, sheet music, or video and recording it needs. Icons on each card show what's there; anything missing is listed above the cards with a way to add it
- Quiz weak spots and coach drills that name a scale or chord with its key now show their notation in the session (it was worked out but hidden)
- A sheet music upload that fails to save now says so

**Next step:**
- The owner looks at it on localhost

## 2026-12-22 — Accounts, on a test copy

- A second Supabase project holds a copy of the data for testing; the real one is unchanged
- Google sign-in with an invite list, Sign out behind the Account button, and separate data per person (database, uploads and what the browser remembers)
- `npm run e2e` now starts a stand-in for Supabase, so it needs no account and no network

**Next step:**
- The owner sets up Google sign-in on the test project and tries it on localhost

## 2026-12-22 — Accounts, on the live database

- The app is called Blue Bridge in the package, docs and prompt titles, and also opens at bluebridge-app.vercel.app
- Live database: a copy of every table is kept in the schema `backup_20261222`, then `20261224_people.sql` was run
- "Not needed" in the pre-session check and teacher's work kept on the device are now remembered per person

**Next step:**
- The owner signs in once on the live app, then run `20261225_people_required.sql`

## 2026-12-22 — Coach chat remembers, sees the card, and asks with buttons

- The conversation stays through a refresh and into and out of a session, per person and per day on this device
- The coach is told the card on screen, goals, quiz weak spots and the weekly review
- Plan changes match item names less strictly, and say why when nothing changed
- The coach's questions, in the chat and on the breakdown card, have answers to tap; the last is "My own answer"

**Next step:**
- The owner tries it on localhost with the real coach (the tests use a stand-in for Claude)

## 2026-12-22 — Tune view in a session, reorganized

- The video and everything that plays, loops, slows or scores are on the left; the step and the changes are on the right
- The player's buttons and menus share one height and sit on equal halves
- The short-timer question ("Only 00:01 on the clock") takes the place of the bottom bar until it's answered
- The step takes two lines at the top, and the ladder opens from "Step 2 of 10"
- Two-bar rows on phones, so chords no longer overlap

**Next step:**
- The owner looks at it on localhost

## 2026-12-22 — Tune covers and artist names

- Covers in the Tunes library now show the first album on which the artist released the tune, looked up on MusicBrainz
- The line under each title is always the artist; search also finds artists

**Next step:**
- The owner looks at it on localhost

## 2026-12-22 — Sheet music keeps the tune layout

- Switching between Play along and Sheet music moves nothing: the sheet replaces the changes on the right, and the recording keeps playing
- Tap a sheet to see it as wide as the screen

**Next step:**
- The owner looks at it on localhost

## 2026-12-22 — Profiles, tenor, the monthly cap and the account menu

- First sign-in asks for name, saxophone and lesson; the account menu changes them, with practice days, dark mode and Log out
- Tenor: written keys, chords, sounds, mic and the coach's wording follow the person's saxophone
- $5 a month of Claude per friend; a weekly review before each person's own lesson
- `20261226_profiles_and_coach_usage.sql` is on the test copy and, after a backup, on the live database

**Next step:**
- The owner tries it on localhost. PR 39 also holds PRs 41 (album covers), 43 (snippets) and 44 (package security fixes)

## 2026-12-23 — Snippets that don't start

- All 376 recordings checked in YouTube's player; Manteca is the only tune with nothing playable
- A tune's video is ready before Play is pressed, so Safari lets the click start it
- A snippet the browser won't start now says to press play on the video; other YouTube errors are shown
- Not reproduced: the owner's failures on Autumn Leaves and Blues for Alice, whose videos play on the owner's Mac in the Claude app's browser

**Next step:**
- The owner tries both tunes on localhost

## 2026-12-23 — Manteca plays

- Its blocked recording is replaced with RCA's own upload; every tune with a recording now has one that plays

**Next step:**
- The owner listens to it on localhost

## 2026-12-23 — Simpler bottom bar in a session

- Done with almost no time on the clock asks one thing: skip this item, or keep practicing
- Coach moved from the bottom bar to the top of the session, beside Exit session
- Every session item laid out left to right on one screen; clearer drill controls with one tempo
- Five fixes from a critique of every practice screen: notes on quiz weak spots, alto keys in scale titles, larger sheet music, a one-row timer and metronome on phones, the tune player on a sideways iPad
- No Notation tab beside the pattern coach; sheet music only on teacher's items and your songs
- Titles in the written key; aeolian, phrygian and lydian written correctly; note stems visible in dark mode
- Seven tunes moved to the key of their default recording, so titles, drills and notes match what you play along with
- The key switcher, tabs and Replace image moved right above the notes

**Next step:**
- The owner tries it on localhost

## 2026-12-23 — Melody written out from your own recording

- Write out the melody, beside Use my own on the sheet the app writes: pick your audio file, see the chorus as notes, fix the wrong ones
- Runs on localhost only, with the transcriber beside the app (`transcriber/README.md`)

**Next step:**
- The owner tries it with a file where a saxophone plays the melody, then decides whether melodies are kept

## 2026-12-23 — Consistent buttons

- Every button uses the same four looks and three heights; picked keys, ratings, switches and steps share one "on" look
- Tabs and switchers, and the plus/minus steppers, are each one shared component

## 2026-12-23 — Written-out melodies are saved

- Each melody and every fix is kept per recording and chorus; Delete melody goes back to the guide tones
- New table `tune_melodies`, already in the live database and the test copy

**Next step:**
- The owner tries it on localhost

## 2026-12-24 — Timer and metronome

- Bigger time and tempo, a line that fills with time or steps with the beat, no boxes, hold plus or minus to keep going
- On a phone, Previous is just the arrow, so Done no longer runs off the edge

**Next step:**
- The owner tries it on localhost

## 2026-12-23 — The log screen fits a phone

- Each item stacks on a phone, so the whole 1 to 5 rating is on screen

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — Simpler drill panel

- Pattern coach and teacher's work: one title in the current key, one line to play, tempo, Score me, Hear it, loop. The rest is behind the info button
- Score me shows the note heard, the sound and a bar per note; marking by hand only after a run the mic missed. Hear it and Loop sit at the top right of the notes; the keys are the only key buttons

**Next step:**
- The owner tries it on localhost

## 2026-12-24 — Exit options in a pop-up

- Exit session opens a pop-up: Log session or Discard session; closing it keeps practicing. On a phone it slides up from the bottom

**Next step:**
- The owner tries it on localhost, together with the drill panel and the timer and metronome

## 2026-12-24 — Shorter Last session tile

- Last session lists the latest five items; an item played in many keys is one row with its minutes added up
- Rows saved together now come back in a fixed order, last item first

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — A tuner on every warm-up

- Warm-ups (and long tones you add) listen through the mic: the written note you hold, large, with a dial for flat and sharp

**Next step:**
- The owner tries it on localhost with the horn; the mic has only heard recorded and made-up saxophones so far

## 2026-12-24 — Simpler session cards

- Cards on Today show what to play, the tune and the minutes; a tap shows the rest, and Edit brings the controls
- A tune's drills are one card, played scale first

**Next step:**
- The owner tries it on localhost

## 2026-12-24 — Session cards, second round

- One bar per card, no part labels, Edit and Regenerate as icons, drills as comma-separated text, and the same cards while editing

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — The session's top line

- Title, minutes, items and buttons share one line on Today, so the cards sit higher

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — Only the minutes beside the title

- The item count and tune are gone from the Session's top line; the cards already show both

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — The log keeps the keys you practiced

- The session times each key; the log screen shows the ones you practiced, to correct, and saves one entry per key
- Next session starts with the keys you skipped
- A drill's instruction no longer ends in a comma when its key name is taken out
- Log session goes straight back to Today, with a "Session logged" message

**Next step:**
- The owner tries it on localhost

## 2026-12-24 — One task and one button on every tune

- A tune step now reads as one task ("Play bars 1–8 by ear") with one blue button, Play. Speed and Score me stay beside it; everything else is behind More options
- Call and response leaves a gap after the last phrase of a loop too

**Next step:**
- The owner tries it on localhost with the horn

## 2026-12-24 — Score me: countdown and a steady beat

- The count-in shows 4, 3, 2, 1 and waits for the mic; the notes light up exactly on the click, at the set BPM
- Each note is a named box: blue is now, green is heard, dashed is missed
- The session's metronome is quiet during a scored run

**Next step:**
- The owner tries it on localhost with the horn

## 2026-12-24 — Score me, one bar at a time

- The bar you're playing is large, with the next one under it; after the run you see the bars you missed

## 2026-12-24 — Goal names in full on a phone

- All goals: each name has room and wraps instead of being cut to "…"; a finished goal's buttons sit under it
- The Coach panel no longer covers Done on a sideways tablet (the new practice bar fixed it); a test now guards that

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — Your note and a round timer in the practice bar

- The bar shows the note you're playing and whether it's flat or sharp, on every item
- The timer is a round button between Previous and Done; its ring is the time left

**Next step:**
- The owner tries it on localhost and says whether the large tuner on warm-ups stays

## 2026-12-24 — PRs 58 to 63 merged together

- The owner approved everything on localhost: goal names in full, the log's keys, the Score me countdown, the one-task tune screen, the session cards, and the practice bar's note and round timer

**Next step:**
- The owner practices with it

## 2026-12-24 — Timer button and the mic's resting state

- The timer button is as tall as Previous and Done, with the icon beside the time
- With no note, the bar says "Mic off" or "Play a note" instead of a dash

**Next step:**
- The owner looks at it on localhost

## 2026-12-24 — Personal details removed from the repository

- The repository is public, so the course's participant profile is gone, and names, job details, the lesson time and real practice history are out of the docs, comments and test prompt. Past entries were edited for this, as an exception
- The migration that adds profiles no longer fills in the owner's; a new database asks for it at first sign-in. Databases that already ran it are unaffected

**Next step:**
- None

## 2026-12-26 — A lick to close the session

- The fun part of a goal session teaches a lick: ten of them, with the real rhythm on the staff, Hear it, Loop, more keys each session, and a link to find the recording
- The staff drawing, the transposing and Hear it are shared with the tunes' sheet music and the drills

**Next step:**
- The owner tries it on localhost

## 2026-12-27 — The recording stops less on tune steps

- Sing and Melody by ear play the whole part without stopping; call and response is off until turned on, and takes longer phrases
- Autumn Leaves (Bill Evans) and Sophisticated Lady (Duke Ellington) start on the right bar

**Next step:**
- The owner tries it on localhost, and says whether to build step-by-step guidance for learning a tune

## 2026-12-27 — Lighter sessions

- A session is at most 35 minutes, with one limit on everything new in it; the last five minutes are always familiar
- Teacher's work is four keys a session, and comes after the goal's main item

**Next step:**
- The owner tries it on localhost

## 2026-12-27 — Notes for the warm-ups

- All six warm-ups show what to play, with Hear it, beside the tuner
- A day with a new lick has no separate fun ending, and stops at 30 minutes

**Next step:**
- The owner tries it on localhost

## 2026-12-27 — Quiz cards in the right first key

- A skill with nothing played this week now gets quiz cards in written C, the first key on the ladder. It used the concert name as if it were written, so alto got Eb and tenor Bb
- The evening tests no longer stop the clock for the other test files, which made a quiz test fail depending on the date and time zone

**Next step:**
- None

## 2026-12-27 — PRs 67, 68 and 69 merged together

- The owner approved the lighter sessions with warm-up notes, the tune steps that keep playing, and the quiz cards that start on written C
- The session's bottom bar says Back and Done

**Next step:**
- The owner says whether to build step-by-step guidance for learning a tune

## 2026-12-27 — Guided stages on the first tune steps

- Sing and Melody by ear go one short task at a time, with the bars and speed set for each

**Next step:**
- The owner tries it on localhost

## 2026-12-27 — Free quiz practice in the easiest keys

- General cards in Practice by type now use written C, G, F, D, Bb and A. They used the concert names as if they were written, so alto got Eb, Bb, Ab, F, Db and C

**Next step:**
- None

## 2026-12-27 — Streak calendar with album stickers

- The Streak tile shows this month's dates, with the cover of the day's main tune stuck on each practiced day, and the streak on the right of the title
- Redone from the owner's reference: the sticker takes the date's place, with the date in a small badge
- Today's sticker drops into place after the day's first logged session, and tapping any sticker shows that day. The tile now lives in `StreakWidget.tsx`

**Next step:**
- The owner looks at it on localhost

## 2026-12-27 — Less in the This week and Last session tiles

- This week: no minutes total, a chart as tall as the card, bars that rise, react and open the day (`DayDetails.tsx`, shared with Streak)
- Last session lists as many items as fit the card's height, with their minutes; the ratings and the session's total are gone

**Next step:**
- The owner looks at it before it goes live

## 2026-12-28 — A livelier Quiz tile

- The tile (`QuizTile.tsx`) asks one of today's questions and takes the answer; Next carries on on the Quiz tab, which counts that answer
- Each answer adds a sticker to a row of five. A note character that asked and reacted was tried and taken out: the owner didn't want it
- When the set is done: the score and Try again for the misses. `GET /api/quiz` also returns today's answers; nothing new is stored

**Next step:**
- The owner looks at it before it goes live

## 2026-12-28 — Vertical session list on phones, and Tunes with only search

- On a phone, Today's session cards are one under the other; iPad and laptop keep the row
- The era filter is gone from Tunes

**Next step:**
- The owner looks at the preview on a phone

## 2026-12-28 — Tenor checked before sharing

- Every tune, lick, drill and quiz card compared on both saxophones: tenor is written a 4th above alto and stays in range
- Fixed what still assumed alto: titles added in the Coach chat that name a key, the chat's idea of the saxophone, YouTube searches, the Major 6th note in Foundations, and a plan left from the other saxophone on a second device

**Next step:**
- Someone plays a real tenor into Score me and the tuner; so far they've only heard test sounds

## 2026-12-28 — The Quiz tile asks every short question

- Listening (a play button and 12 piano keys), chord, scale and progression questions are asked on the tile too. Before, a day without a short notation question showed only Start
- Still on the Quiz tab only: progressions and scale patterns on a staff, and very long answers

## 2026-12-28 — All of today's quiz in the tile

- The tile runs the whole set, every kind of question, and ends on the score. It no longer sends you to the Quiz tab halfway
- Try again starts today's set over in the tile. No text beside it any more
- One name per note where you name what you hear (C#, Eb, F#, Ab, Bb). The reading drill keeps both, because its staff can show either

## 2026-12-28 — Foundations topics expand and collapse

- Scales, Chords, Progressions and Intervals are sections in the Foundations menu instead of filter buttons, on every screen size

**Next step:**
- The owner looks at it on localhost

## 2026-12-28 — Guided stages approved

- The owner tried the stages on localhost and approved them (PR 70)

**Next step:**
- The owner practices with it

## 2026-12-28 — The Quiz tab fills the page

- The Quiz tab and its rounds are as wide as Today and Library, on the same grid. The daily set shows the stickers from the Quiz tile
- Reading speed and Weak spots sit beside the daily set. Each type has its own Start; 5 or 10 cards is chosen once, above them
- Coach is at the end of the top bar, with the account button before it

**Next step:**
- The owner looks at it on localhost

## 2026-12-28 — Listening questions look like sound

- An outline speaker replaces the play triangle, with no panel behind it. Its waves move while the sound plays. The same on the Quiz tab
- The answers stay locked until you've played the question
