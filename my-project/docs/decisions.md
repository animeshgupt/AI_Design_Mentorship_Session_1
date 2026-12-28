# Decisions Log

Append-only. Each entry records a decision, the reasoning behind it, and any alternatives considered.

---

## 2026-06-23 — Session 3 / Pre-Session 4 Work

**Decision: Quality risk reframed from repetition to session structure**
- Old risk: plan collapses into the same items day after day (repetition)
- New risk: system generates a list, not a structured session — user still makes decisions mid-practice about order, time, and approach
- Reason: surfaced during a live practice session today. Repetition was theoretical; session structure was felt firsthand. Three specific gaps confirmed: no sequencing/time-boxing, no variation injection, no inventory visibility.
- Implication: build the session brief first, not a freshness rule

**Decision: Inventory built via chat, not a form or bulk import**
- Alternatives considered: manual form entry, CSV import
- Reason: the chat interface already exists and `add_practice_topic` tool already works. Conversational inventory building fits how the owner actually works — they can tell the coach what they've practiced and it writes it to Notion naturally.

**Decision: Notion write-back appends to each item's own page**
- Alternative: write a single session summary page
- Reason: practice history lives with the item it belongs to. Future sessions can pull an item's full history without cross-referencing a separate log. Simpler schema, more useful structure.

**Decision: Supabase switched to server-side pattern with service role key**
- Old pattern: `NEXT_PUBLIC_SUPABASE_ANON_KEY` in a single shared client, imported in client components
- New pattern: `SUPABASE_SERVICE_ROLE_KEY` (no NEXT_PUBLIC_ prefix), client only imported in API routes
- Reason: `NEXT_PUBLIC_` prefix bundles the key into client-side JS. Service role key must never reach the browser. Rule going forward: if you need Supabase in a component, create an API route instead.

**Decision: One YouTube link per session (weakest item only)**
- Alternative: one link per technique item
- Reason: keeps the brief focused. One well-matched video is more actionable than several. Can expand later once the pattern is established.

**Decision: Parked beyond class — notifications, audio analysis, multi-user, teacher plan integration, progress dashboard, plateau detection**
- Reason: all are desirable but none test the primary quality risk. Session 4 is about proving the session brief concept works. These expand scope without changing what we learn.

---

## 2026-07-08 — UI Overhaul

**Decision: Chat-driven plan edits use a propose-then-confirm pattern, never silent auto-apply**
- Alternative: let the coach directly mutate today's plan when it detects an edit request in conversation
- Reason: an LLM silently changing what you're about to practice based on a text interpretation is too risky to trust blindly — a structured proposal card (topic/action/reason) with explicit Accept/Reject keeps the user in control while still letting the coach act
- Implication: required switching the chat API's response stream from raw text to NDJSON so proposal events and prose text can be distinguished mid-stream

**Decision: Mid-session plan edits stay local to the session player, not synced back to the main screen**
- Alternative: keep one shared `brief` state and have the session player mutate it directly
- Reason: session logging (`SessionFeedback`) only ever needs practiced-items' minutes keyed by Notion ID, not the live edited item list — no correctness reason to entangle session-in-progress state with the pre-session plan state
- Implication: editing the item currently being timed (remove or swap) resets the running timer, since it's now a different task than what was being measured

**Decision: New Supabase `session_log` table for streak/history tracking**
- Alternative: derive streak/history from Notion's per-item `Last Practiced` date
- Reason: Notion only stores the single most recent practice date per item, overwritten on every log — it can't reconstruct a month of history. A dedicated log table (one row per practiced item per session) is required for any real calendar/streak view.
- Note: `supabase-js` can't run DDL, so the table has to be created once manually via the SQL migration file — the app degrades gracefully (shows a setup hint instead of erroring) until that's done

**Decision: Auto-generate sheet music notation before falling back to manual upload**
- Alternative: always require a manually uploaded image
- Reason: most technique items (scales, arpeggios) can be parsed from their topic name and rendered correctly with proper Eb alto sax transposition — removing the upload step entirely for the common case. Manual upload remains as a fallback for anything that can't be parsed (repertoire, ambiguous topics) or where the auto-generated version is wrong.

**Decision: Identical fixed-panel app shell on both the main screen and session screen**
- Alternative: let the session (practicing) screen have its own distinct, simpler layout
- Reason: consistency — once the main screen's pattern (sticky header, fixed edge-pinned side panels below it) was established, carrying it into the session screen made the app feel like one coherent tool rather than two different UIs stitched together

---

## 2026-07-08 — System Memory + Session-Quality Fixes

**Decision: Supabase `practice_items` overrides Notion's fields when generating a plan**
- Alternative: keep reading rating/gap/times-practiced straight from live Notion properties, as before
- Reason: the spec's data flow always intended Supabase to be the system-memory driver of plan generation, with Notion as the journal. Notion's fields happened to work as a stand-in earlier only because both are updated together on submit — merging Supabase state in makes the dependency explicit and correct for cases where they'd diverge (e.g. tempo_target/spaced_repetition tracking that doesn't exist in Notion at all)
- Implication: items never yet practiced (added via chat, no `practice_items` row) fall back to their raw Notion values, since there's no state to override with yet

**Decision: Enforce the 30–40 minute session target with server-side math, not prompt wording alone**
- Alternative: keep relying on rule 5 in the prompt ("total minutes must be 30–40") and hope the model complies
- Reason: live testing showed Claude Haiku missing the target on roughly 1 in 3 generations (e.g. totaling 24 minutes) even with the rule explicitly stated. A deterministic rescale (`normalizeMinutes`, scale item minutes toward a 35-min midpoint when the raw total falls outside range) guarantees the invariant regardless of model reliability
- Implication: on the (currently rare) run where rescaling triggers, one item can end up disproportionately large relative to the others — worth watching over more real sessions, not yet fixed further since it hasn't shown up as a practical problem

**Decision: Explicit sequencing rule added to the plan-generation prompt (warm-up → technique → repertoire → cool-down)**
- Alternative: assume the model would infer coherent session ordering from context alone
- Reason: it didn't — the prompt ranked items by priority score (rating/gap/times-practiced) but never instructed on output *order*, so a live-generated brief put a never-practiced scale ahead of the warm-up item. This is the exact "session, not a list" risk called out in the docs, caught by actually generating and reading a brief rather than reviewing the prompt in isolation
- Implication: priority score still decides which items make the cut and how much time each gets; the new rule only governs their position in the sequence

---

## 2026-08-03 — Agent Behavior: Guidelines, Guardrails, Validation Check

**Decision: Freshness is left to the model's judgment, enforced by giving it the missing context, not by hard-coded rotation logic**
- Alternative: deterministic anti-repetition rule in code (e.g. force-exclude an item that appeared in the last N sessions)
- Reason: a live test showed the model wasn't ignoring a freshness instinct — `buildBriefPrompt` simply never received what it picked last time, so there was nothing to compare against. Passing in the previous session's topics and adding an explicit rule to notice and vary lets the model exercise real judgment instead of following a rigid rotation that could override legitimate priority-driven repeats (e.g. a genuinely still-weak item that should keep resurfacing)
- Implication: item *selection* can still repeat when priority legitimately says it should — the guideline only governs how the approach is varied, not whether the same item can be chosen again

**Decision: Add a `repeatWarning` validation check on the generated brief rather than trust the freshness guideline alone**
- Alternative: ship the freshness guideline and consider the risk closed
- Reason: since freshness is explicitly left to model judgment (not hard-coded), it can still fail silently. Re-testing confirmed this is a real case, not hypothetical: item selection stayed identical after the fix, and the check correctly flagged it even though the model's variation text had changed
- Implication: the guideline and the validation check do different jobs — one nudges behavior, the other makes a residual failure visible instead of silent. Both are needed

**Decision: Partial-logging guardrail placed on `SessionPlayer`'s exit flow, not `SessionFeedback`'s checkboxes**
- Alternative: build the confirmation checkpoint into `SessionFeedback` as originally scoped, matching the shape of the original `FB_PARTIAL_03` evaluation case
- Reason: tracing the actual code showed the checkbox-based partial-logging path only exists in the old, disposable spike page (`src/app/spike/page.tsx`) — the real app always passes `actualMinutes` into `SessionFeedback`, so checkboxes never render there. The real, current-app version of "practiced but never logged" is exiting `SessionPlayer` mid-session, which silently discarded all progress with zero write-back and zero confirmation
- Implication: confirmed with the user before building — the guardrail targets where the risk actually lives in the current build, not where the original (now-superseded) evaluation case assumed it would

---

## 2026-08-03 — User Experience: Goals Feature, YouTube Guardrail

**Decision: Goal progress is an aggregate across a topic group, computed live, shown as two separate numbers (frequency, rating) rather than one blended score**
- Alternatives considered: a single blended score; goals tied to one specific inventory item instead of a group; freeform self-reported progress independent of tracked data
- Reason: the user explicitly wanted goals to span multiple related topics (not one item), wanted the two dimensions (how often, how well) visible separately so a low score is diagnosable rather than opaque, and wanted no new rating scale invented — reuse what's already tracked
- Implication: goal progress has no persisted state of its own — `computeGoalProgress` derives it fresh from `session_log` and `practice_items` every time, so there's nothing to keep in sync or drift out of date

**Decision: Goal target dates are optional and freely movable, with no pressure mechanics**
- Alternative: a fixed deadline, or streak-style pressure framing (e.g. "X days left," urgency coloring)
- Reason: user explicitly said the target needs to be adjustable to a later date specifically to reduce pressure to hit it on time — the goal is a orientation marker, not a countdown
- Implication: documented as a standing rule in `CLAUDE.md` so future work doesn't add urgency framing to this feature by default

**Decision: `set_goal` chat tool applies immediately, like the inventory tools, not via the propose/accept pattern**
- Alternative: route goal creation/edits through the same `propose_plan_change`-style confirm card used for today's-plan edits
- Reason: goals are long-term inventory-adjacent state (like `add_practice_topic`/`update_practice_topic`), not an edit to today's already-approved session plan — the existing ownership split (long-term state applies immediately, today's-plan edits need confirmation) already covers this correctly without inventing a third pattern
- Implication: a goal set via chat takes effect immediately; there's no accept/reject step, consistent with how inventory topics already work

**Decision: YouTube relevance issue treated as a guardrail-needing AI risk, not a UI-only fix**
- Alternative: just add a disclaimer label and call it done
- Reason: the `user_experience` workflow's own guidance is that a structural gap dressed as only a UI cue is decoration over a real hole — confirmed live that the video can be genuinely topically wrong, which is a hallucination-adjacent risk (confidently presenting an unverified match), not just a cosmetic concern
- Implication: two changes, not one — tightened the search query using the parsed canonical scale name (reduces the failure rate) *and* added the verify cue (makes the residual risk visible) — logged as a known, partially-mitigated gap in `agent_behavior_design.md`, not a closed one

**Decision: Fixed the "missing table" error-detection bug in both `goals.ts` and the pre-existing `sessionLog.ts`, not just the new file**
- Alternative: fix only the new `goals.ts` code being written, leave `sessionLog.ts`'s copy of the same check alone since it wasn't part of this task's scope
- Reason: live-testing `/api/goals` against a not-yet-created table surfaced that the check only matched a direct-Postgres error code (`42P01`), never the actual PostgREST error Supabase's client returns (`PGRST205` / "Could not find the table...") — meaning the identical, older check in `sessionLog.ts` was silently broken the same way and had just never been exercised against a real missing-table case
- Implication: worth remembering that a graceful-degradation path is unverified until it's actually triggered once — "the code has a fallback" isn't the same as "the fallback works"

**Decision: Worked around the live `goals.title not null` constraint in code instead of depending on a schema migration**
- Alternative: keep asking the user to run `alter table goals drop column title` before goal creation would work
- Reason: two rounds of the user hitting the same constraint error made clear that depending on an out-of-band manual SQL step (this session has no working DB/CLI access) was the actual blocker, not the app code. `createGoal` now inserts an empty-string placeholder for `title` — satisfies the constraint without needing the column dropped, and the app never reads or exposes it anywhere
- Implication: the `title` column is now permanently unused dead weight in the schema until someone runs the drop migration by hand — harmless, but worth cleaning up eventually. The already-written drop-column migration file was deleted since it's no longer a dependency for anything to work

**Decision: Per-row goal creation simplified to date-only + Confirm/Cancel, dropped the "assign to an existing goal" dropdown**
- Alternative: keep the `<select>` letting a row either join an already-existing multi-topic goal or start a new one
- Reason: user explicitly asked for the add-goal interaction to be "only a date — nothing else," confirm or cancel. The existing-goal-picker added a decision the user didn't want to make from this entry point
- Implication: a topic can no longer be added to an existing multi-topic goal from the Inventory row UI — each "+ Add goal" click always creates a new single-topic goal. Multi-topic goals still exist as a data-model capability (unchanged `topicIds` array) and remain reachable via the `set_goal` chat tool, which still supports grouping multiple topics by name in one call

**Decision: Goal management moved from its own tab into the Inventory tab, after real browser testing showed the separate tab felt disconnected**
- Alternative: keep the standalone Goals tab (`GoalsPanel.tsx`) as originally built and designed through Steps 1–4
- Reason: user feedback after actually clicking through — goals are fundamentally about grouping existing inventory topics, so assigning them from inside the Inventory view (where those topics already live) matches the mental model better than a separate creation form in a different tab. Confirmed with the user this meant merging the *workflow*, not changing the underlying aggregation model (goals still group multiple topics; frequency/rating are still computed live and shown separately)
- Implication: `GoalsPanel.tsx` deleted; `InventoryTable.tsx` now owns goal display and assignment (progress cards above the table, a per-row "+ Add to goal…" control). `lib/goals.ts`, `/api/goals`, `GoalsSummary.tsx`, and the `set_goal` chat tool were untouched — the data layer was already correct, only the UI entry point was wrong. Worth noting for future work: the four-lens/ownership/interaction-flow conversation steps didn't catch this — it only surfaced from an actual click-through, which is the reason those workflow steps insist on applying changes to the real build rather than stopping at a design doc

---

## 2026-08-11 — Evaluating for Scale Workflow

**Decision: Cleaned up `CLAUDE.md` — removed stale Session-4 status framing, merged duplicate sections, trimmed status notes to pointers**
- Alternative: leave it as-is, or do a full rewrite
- Reason: the file still described the project as "Building — POC (Session 4)" with a completed build-order list as "Current Focus," months after all four items shipped and were verified; Working Preferences and Communication Style duplicated the same guidance twice; "Things I'm Learning" mixed durable technical facts with one-time reflections already captured in `session_log.md`
- Implication: `CLAUDE.md` now points to `session_log.md` for current status instead of embedding a snapshot that goes stale; the Agent Guidelines section was tightened to rule + one-line reason each, full reasoning stays in this file

**Decision: FB_PARTIAL_03's original scenario is closed; the underlying risk survives narrower, as a documented residual, not a new primary risk**
- Alternative: elevate the in-progress-item exit gap to a new tracked risk with its own fix
- Reason: traced the real code path (`SessionFeedback.tsx`, `SessionPlayer.tsx`) and confirmed the original test (unchecking practiced items in a feedback form) can't happen anymore — the real app only ever shows already-completed items, no checkboxes. What remains is narrower: `requestExit()`'s confirm guardrail only triggers once `actuals.current` is non-empty, so exiting before the first "Done" click (or with no `beforeunload` handler backing it up) still discards silently. User's call: log it as a known residual rather than building a fix now
- Implication: `docs/evaluating_for_scale_design.md` documents this; no code change made

**Decision: LLM-as-judge calibration accepted despite being mostly circular, because the two non-circular signals (a retest and a fresh live-generated case) both held**
- Alternative: treat the circularity as disqualifying and insist on more independent test cases before trusting the judge at all
- Reason: 2 of 4 judged outputs were the literal anchor examples the rubric was built from (agreement there was guaranteed, not evidence); but a live API call against REP_DOMINANT_03 (synthetic inventory, real Claude Haiku call via `buildBriefPrompt`'s logic) surfaced a genuine, non-circular finding — the Step 1 rubric has no vocabulary for anything outside repeat-day freshness scoring
- Implication: rubric scope confirmed correct for this domain (practice items take multiple days to improve, so repeat-day repetition is the real risk) rather than expanded — user's call, not assumed

**Decision: Curriculum/pacing progression named as the primary quality risk likely to surface at 100× scale, carried forward as a flagged-but-unevaluated risk rather than folded into the existing rubric**
- Alternative: treat the existing repetition/freshness rubric as sufficient for the scaling reflection
- Reason: at single-user scale, the user manually plays the role of a curriculum module system — deciding when they've outgrown material and adding the next thing via chat. At 100×, no learner would have that manual override; the system would need to detect readiness itself. This is a different failure mode than repetition (which Session 2/3's test matrix targeted) and wasn't previously named as a scored risk
- Implication: two honest detection signals identified (sustained mastery-level rating across sessions, explicit self-report via chat) — a fixed time-in-module trigger was explicitly rejected as not honest enough. A **linear** module system (fixed skill/knowledge sequence, advanced by those signals, with spaced review pulled from earlier modules) is deferred as real-but-beyond-class, alongside cost/speed optimization, which has no informed lever yet since there's no real multi-user usage data to reason from

**Decision: Removed the "Primary Quality Risk" (session structure) section from `CLAUDE.md`; recorded here instead**
- Alternative: keep it in `CLAUDE.md`, either as-is or marked RESOLVED inline
- Reason: a 3-pass review of `CLAUDE.md` (reusable / worked / stale) flagged it as stale — it described the pre-build problem ("the system generates a list, not a session," no sequencing/time-boxing/variation/inventory visibility) as if still open, but `CLAUDE.md`'s own "How The App Works" section confirms the session brief (sequenced items, time per item, variation suggestion, YouTube link) shipped and was verified. Left in place, it misleads a future read into thinking the core problem is unsolved. It's historical rationale for a decision already made, which belongs in this append-only log, not as a standing instruction in `CLAUDE.md`
- Implication: original text preserved verbatim below for the record —
  > **Session structure** — the system generates a list, not a session. Without sequencing, time allocation, within-session variety, and day-to-day freshness, the user still makes decisions mid-practice. Confirmed in a live practice session (not mock testing). Three specific problems: (1) No session structure — no ordering or time-boxing per item; (2) No variation injection — user only knows patterns the teacher wrote, system doesn't offer alternatives; (3) No inventory visibility — everything learned before the last 3 exercises is invisible, no sense of progress.

---

## 2026-11-11 — Session Player, Notation, Metronome, Dates

**Decision: Log sessions by the player's local date, sent from the client**
- Alternative: keep UTC timestamps, or pick a fixed server timezone
- Reason: UTC pushed evening sessions onto the next day, breaking streaks and Last Practiced
- Implication: `/api/log-session` and `/api/session-log` accept `practicedAt`; historical rows were corrected. `prompt.ts` days-since is still server-side UTC (known, small)

**Decision: Show all notation in written (Eb alto) pitch; the AI picks the concert key**
- Alternative: concert pitch, or a user-chosen key
- Reason: the user reads and plays written pitch; letting the AI rotate keys adds variety without a decision before practice
- Implication: the model returns a concert `key`; the server converts it to a readable written key and fills `{key}` in the text. The prompt forbids naming notes or keys directly

**Decision: Metronome settings live per item in Notion (time signature, subdivision, tempo), and tempo changes are written back**
- Alternative: one global metronome setting
- Reason: different exercises need different meters and tempos; saving the last tempo lets the next session start where this one ended
- Implication: three new Notion fields; tempo is saved on session submit, not on every click

**Decision: Home practice card optimizes for "trust the plan, and swap"**
- Alternative: show the AI's full why sentence on the card
- Reason: in ideation the user said numbers (rating, days since, times played) convince more than a sentence
- Implication: why moved to a tooltip (still readable by screen readers); cards are uniform with two-line titles

**Decision: Three radius tiers (control / inset / surface) as the only radius tokens**
- Alternative: ad-hoc `rounded-*` per component
- Reason: nested surfaces looked inconsistent; tiers make nesting predictable
- Implication: documented in `globals.css` and `CLAUDE.md`, with listed exceptions (chart marks, chat bubbles, edge-pinned panels, stepper segments)

**Decision: Added the missing `Sheet Music` URL field to the Notion database**
- Alternative: move sheet-music links to Supabase
- Reason: the code already read and wrote this field; it just never existed in Notion, so saves were failing
- Implication: no code change needed; verified with a round-trip write

---

## 2026-12-13 — Foundations Library (curriculum design, step 1)

**Decision: Stable music facts live in a versioned file in the repo (`data/library/library.json`), not in Notion or Supabase**
- Alternative: a Notion "Library" database, or Supabase tables loaded by a seed script
- Reason: the facts (scales, chords, progressions, intervals, patterns and their relations) rarely change and the owner wants to browse them inside the app, not in Notion. Reading the file directly needs no migration, no loader and no network call
- Implication: `src/lib/library.ts` types and reads it; Notion keeps only practice items. Practice items will later point at library concept ids (step 2 of the design)

**Decision: The new view is called "Foundations", separate from the existing "Library" (practice items)**
- Alternative: rename the existing Library view, or merge both into one
- Reason: "Library" already means the practice-item inventory in the app; reusing the name would mix stable facts with personal, changing items
- Implication: new nav item `Foundations` (`FoundationsView.tsx`), read-only for now. Name can change if it doesn't feel right in use

**Decision: Foundations shows notes in written Eb-alto pitch only, no concert keys**
- Alternative: a concert-key picker with "Concert C · written A" labels (built first, then replaced the same day)
- Reason: the owner thinks in the keys they finger; concert labels added a translation step they didn't want
- Implication: the key picker lists written keys; the view converts to concert internally only because the spelling helpers in `notation.ts` take a concert root. The session player keeps its own labels unchanged

**Decision: Spell notes from the library's degree formulas at view time, not store notes per key**
- Alternative: store the notes for every key in `library.json`
- Reason: one formula per concept stays the single source; the existing letter-based speller in `notation.ts` already spells correctly
- Implication: new additive helpers in `notation.ts` (`spellFormula`, `modeParentRoot`, `progressionRoots`); the root spelling is whichever needs the fewest accidentals, so a few keys flip enharmonically (Db Locrian shows as C# Locrian)

**Decision: Altered formulas use the standard book spelling**
- Alternative: keep `1 b2 #2 3 b5 #5 b7`
- Reason: the old spelling produced double flats and E#-style notes (Bbb in some keys)
- Implication: altered is `1 b2 #2 3 #4 b6 b7`, alt7 is `1 3 b7 b9 #9 #11 b13`; the #9 still reads as a sharpened 2nd (B# in A altered)

## 2026-12-14

**Decision: The app shows written Eb-alto pitch only, everywhere**
- Alternative: concert keys, or both
- Reason: the owner thinks in the keys they finger; concert labels were removed from notation labels and tune suggestions
- Implication: data stays in concert internally; the only concert-pitch UI left is the chord-entry box, because lead sheets are written in concert

**Decision: The warm-up routine is set by the system, not stored as practice items; no cool-down**
- Alternative: routine steps as Practice Log items, plus a cool-down block
- Reason: a fixed opener shouldn't compete with items for plan time or clutter the log; a cool-down added time without value
- Implication: `data/routine.json` + `src/lib/routine.ts`; routine ids are skipped for sheet music and write-back

**Decision: Library is a side-menu group holding Goals, Practice items, Foundations and Tunes**
- Alternative: tabs inside one Library page, or a combined "Goals & practice" page
- Reason: the combined page mixed two jobs (what I'm working toward vs. what I practise) and felt wonky
- Implication: Practice items only adds, edits and deletes; goal actions live only on Goals

**Decision: Goals are a tune, a skill or a practice item, in 3 priority slots with a 1, 2, 1, 3 rotation**
- Alternative: up to 3 unordered active goals, focus = least recently practised
- Reason: the owner wants to set priorities explicitly; slot 1 gets about half the sessions
- Implication: priority = `goals.position`; Up next is unlimited; Done keeps finished goals; a goal due within 14 days overrides the rotation; adding happens only from an empty slot; goal progress stays derived

**Decision: The coach suggests practice items for a tune; the owner picks**
- Alternative: the coach adds them automatically
- Reason: keeps ownership with the player; the top 3 are pre-ticked to make the default easy
- Implication: suggestions come from chord analysis (`tunePrep.ts`), never added without a tick

**Decision: Tune data licences: JSIR (CC BY-SA 4.0) and JAAH (CC BY-NC-SA 4.0), personal use only**
- Alternative: scrape chord sites, or enter changes by hand
- Reason: open, citable datasets with recording timings
- Implication: attribution kept in `tunes.json`; JAAH's non-commercial licence means this stays a personal app

**Decision: Deleting a practice item sends its Notion page to Notion's trash**
- Alternative: move it to the Practice Log Archive database
- Reason: the Notion client used here can't move pages between databases; trash is restorable for 30 days and never a hard delete
- Implication: the confirm dialog says it's archived, not erased

**Decision: Tunes are learned on a 10-rung ladder, part by part**
- Alternative: three stages (Melody, Backing, Improv) plus "Part learned"
- Reason: common jazz-teaching order (listen, sing, by ear, roots, guide tones, arpeggios, from memory, keys, improv, review) gives a concrete next action
- Implication: progress in `tune_progress` per rung + part; a repeated A counts once; code picks the next step (deterministic for now)

**Decision: One new step plus a short recap per session, at most 2 new steps a day; listening is homework**
- Alternative: run as many rungs as you like in one sitting, with Listen as step one in the session
- Reason: the owner wants every session action-oriented and the material to consolidate between sessions
- Implication: "Got it" asks for a 1–5 rating (1–2 repeats next time, 4–5 offers one more); "Come back tomorrow" with an override; Listen never blocks the ladder

**Decision: Pace comes from the goal date and slot share, never cramming**
- Alternative: fixed pace, or squeezing steps to hit the date
- Reason: realistic plans; slot 1 gets about half the practice days, slots 2–3 a quarter each
- Implication: week-by-week outline, ahead/on track/behind, and a suggested later date when the date doesn't fit at 2 steps a session; practice days a week is a setting (default 5)

**Decision: Goals live only on Home (no Goals tab)**
- Alternative: a separate Goals page alongside Home
- Reason: the owner sees goals on Home already; one place to manage them
- Implication: Home's goals tile holds every action (menu, drag, Up next / Done drawer)

**Decision: Apple-like visual language via theme tokens**
- Alternative: keep the indigo accent, serif headings and uppercase labels
- Reason: the owner asked for an Apple-like feel
- Implication: system font stack, system-blue accent, grouped greys / true black, translucent material token, segmented controls; component tweaks limited to ui/button, card, dialog

## 2026-12-17

**Decision: Skill-goal sessions are built in code, not by the model**
- Alternative: let the model plan the keys and minutes
- Reason: the ramp, two-day rule, recaps and daily cap are exact rules; the model drifted from them
- Implication: no model call when today's focus is a skill goal with a pattern coach; tune goals still use the model

**Decision: "All 12 keys" is learned 2 keys at a time, ramping to 4**
- Alternative: all 12 keys every session, or a fixed number
- Reason: the owner asked for a few keys at first, growing over sessions
- Implication: two good sessions in a row add a key, a miss takes one away (2–4); a key is learned only when clean on two different days; learned keys come back at 1/3/7/21 days

**Decision: A skill goal can finish after one pattern**
- Alternative: every skill goal runs the whole pattern ladder
- Reason: the owner chose "Done at 12 keys, straight up/down"; harder patterns become a new goal later
- Implication: `finish_pattern` on goals; the next goal is suggested, never auto-added

**Decision: Tests run on Node's own test runner with in-memory fakes**
- Alternative: vitest against a test Supabase project
- Reason: no new packages, and no way to touch real Notion/Supabase data
- Implication: `npm test`; any network call outside the fakes fails the test

**Decision: The coach decides pacing; the ladder sets the limits** (2026-12-17)
- Alternative: keep deterministic pacing only, or let Claude plan freely
- Reason: the owner chose "Both at once" — keys and tune steps paced together, with guardrails, reasons on the plan and an override
- Implication: proposals that break a ladder rule are rejected back to Claude; every applied change is shown with a reason and can be undone for the day; the coach can be switched off and then the old planner runs unchanged

**Decision: First-look tune cards show only a recording** (2026-12-17)
- Alternative: open the full tune player
- Reason: the owner: the card asks you to listen, the ladder controls had nothing to do with it
- Implication: Listen tab with a recording picker; unplayable recordings are skipped automatically and remembered on the device

**Decision: Quiz cards are multiple choice and made in code** (2026-12-17)
- Alternative: note-by-note tapping, or cards written by Claude
- Reason: clear right/wrong feedback in a few minutes, deterministic and testable, no API cost
- Implication: "Spell it" picks the correctly spelled set among near-misses; cards come only from active goals and this week's practice

**Decision: The quiz gets its own page, in three sections** (2026-12-17)
- Alternative: keep the quiz as a dialog off the Today tile
- Reason: the owner wanted notation, ear and sequence questions with room to practise one type at a time
- Implication: a Quiz top tab (`?view=quiz`) with today's set and practice by type (Notation, Ear, Sequences, Mixed, rounds of 5 or 10). The section comes from the card key, so no new column. Free-practice answers move the spacing but leave `last_seen_on` alone, so they never finish today's set. "Sequences" means "which progression / which scale pattern is this", read or heard (the owner's pick on the decision card), not "what comes next"

**Decision: Drills for hearing and reading notes, answered on the horn through the mic** (2026-12-17)
- Alternative: borrow other ideas from teoria.com / TrainEar / musictheory.net first (notes against a chord, extended chords, rhythm)
- Reason: the owner chose naming the note they hear first, said reading speed matters just as much, and will use the mic on iPhone, iPad and Mac. This lifts "audio analysis (pitch)" out of Parked, for note names only: no intonation or tempo scoring
- Implication: "Name the note" cards (`hear:note:<written key>:<semitones>`: a I–IV–V–I, then one note; 12 written choices named by their role in the key) are spaced like other cards. Reading speed is a timed drill, not spaced cards, with runs kept in `reading_runs`. The mic matches by pitch class (any octave counts) and pauses while the app plays

**Decision: Name the note plays the note on its own** (2026-12-17)
- Alternative: a I–IV–V–I first, then the note, named by its role in the key
- Reason: the owner asked for just the note and a guess, no chords
- Implication: cards are `hear:note:<written note>` (12 in all), answered on the same 12-note pad as reading speed ("C#/Db" style labels). Hearing a note against a key or chord is still on the idea list

**Decision: Ear is single notes only** (2026-12-17)
- Alternative: keep interval, chord quality, scale and melody ear cards alongside Name the note
- Reason: the owner: "Name the note and ear should be the same.. do only notes--no chords"
- Implication: the Ear tile is the name-the-note round; the separate Name the note drill tile is gone (Drills keeps Reading speed). Old ear cards stay in quiz_cards but are filtered out (`isRetired`), so they never come due or show as weak spots. Goals no longer add ear cards; one note card can join the daily set when a goal is active. Sequences "hear" cards are unchanged

**Decision: Teacher's work is typed in, read by the coach, and confirmed before it's saved** (2026-12-17)
- Alternative: add the teacher's item straight to the Practice Log as a Notion item (Source = Teacher)
- Reason: the owner wants the coach to understand what they're asked to do (e.g. "1, 3, flat 5, 6, flat 7 in all scales" = those degrees from all 12 roots), break it into small steps, and share the time out evenly, not just store a row. They picked "let the coach decide each time" for how keys fit: the coach proposes spread (a few keys a day until the lesson) or every key every session, plus minutes per key, and they can change it before saving. Notation in written Eb whenever it's notes
- Implication: new `assignments` table (not Notion). Each session's Technique gets one card per key (`routine:assignment:<id>:<key>`, logged to session_log only); progress is read back from session_log, never stored. At most 15 minutes of teacher's work a session; missed keys roll forward; once all keys are played it goes round again. The coach (Opus 5.5) only reads the text; `normalizeDraft` checks keys, degrees, minutes and dates. Lifts "Teacher plan integration" out of Parked. The old Notion Source = Teacher items still work

**Decision: One sax sound everywhere** (2026-12-17)
- Reason: the owner chose it as the first next step; the pattern coach's synth sounded unlike the quiz
- Implication: `src/lib/saxSampler.ts` is shared by the quiz and the pattern coach's Hear it (click track unchanged)

**Decision: The Coach chat breaks practice down too, instead of adding a plain item** (2026-12-17)
- Alternative: keep add_practice_topic for everything typed in chat
- Reason: the owner told the Coach chat "1 3b 5 7b 6 and 7b 5 3b 1 6 of all 12 keys" and got a bare Notion item with no notation or key breakdown. They meant this flow when they said "using the coach"
- Implication: new chat tool `break_down_practice` runs the same reader as the Teacher's work tile and shows the breakdown card in the chat (notation, keys, split, steps), saved only on tap. add_practice_topic is now only for a plain item asked for as is. Degrees may be typed "3b"; a line can end below the root ("-6"); a line is moved an octave when that keeps it on the horn

## 2026-12-17 · Assignment reader: no forced tool call on Opus 5.5
Opus 5.5 answers a forced `tool_choice` with a 400, so the Coach chat's breakdown failed and the chat model kept saying "Let me try that again". The reader now offers `record_assignment` with `tool_choice: auto` and `strict: true`, adaptive thinking at low effort, and server-side fallbacks. When a breakdown fails, the chat says so plainly (nothing saved) instead of letting the model retry in text; its follow-up reply can no longer call tools.

**Decision: A goal check runs before every plan; a dead goal is surfaced, never removed on its own** (2026-12-17)
- Alternative: drop goals whose tune, skill or item disappeared automatically
- Reason: the owner wants every plan checked against the goals, and to stop planning around goals whose practice item or skill was deleted. Removing a goal is their call, so the plan asks
- Implication: `src/lib/goalCheck.ts` flags an unfinished goal when its tune is gone from Tunes, its skill from Foundations, or its own practice item from the Practice Log (deleted or archived). A goal under 10 minutes old is not flagged (Notion can lag). Flagged goals are left out of focus, the coach and recaps, and the plan card offers "Put item back" (tunes and Foundations skills) or "Remove goal". `fetchPracticeLog` now reads every page, not just the first 100, so a long log doesn't look deleted

**Decision: New practice items are always in the next plan, and the chat asks if they're a goal** (2026-12-17)
- Alternative: leave new items to the planner model, which in a goal session never saw them
- Reason: the owner asked that an item added in the Coach chat reliably reaches the next plan, and that they're asked whether it should be a goal. They chose to ask only for practice items, not for teacher's assignments (those already get their own slot each session until the lesson)
- Implication: an ungrouped item never played yet is "new": up to 2 a session (oldest first, 5 min each, in Technique) are put in by code, the rest come next time. After the chat adds an item, today's plan rebuilds (or asks, if edited) and a card asks "Make it a goal too?"

**Decision: How many new items join a session follows the goals, not a fixed 2** (2026-12-22)
- Alternative: keep the hard cap of 2 new items a session
- Reason: the owner asked that the number adjust to their overall goals instead of being fixed
- Implication: `src/lib/newItems.ts` sets the usual number: up to 4 with no active goals, 1 when the focus goal is due within 14 days, else 2 (3 when 6 or more are waiting). The adaptive coach sees the waiting items and can propose another number (0 to 4, never more than are waiting) with a reason via `propose_new_items`; it shows on the plan card and "Do it the usual way" undoes it. Weekly review doesn't set it. The decision is saved with no goal (goal_id null)

**Decision: The Practice Log moves from Notion to Supabase** (2026-12-22)
- Alternative: keep items in Notion and their history in Supabase
- Reason: the owner chose one source of truth. With two stores, items and goals drifted apart (goals linked in Notion while the goals table was empty)
- Implication: `practice_items` now holds each item's fields (notes, sheet, metronome, concepts, pattern, source, tune link, created/archived) as well as its history. The 20 Notion rows were copied with their Notion page ids as `notion_id`, so session_log, goals and pattern_progress still match. `src/lib/notion.ts` keeps its name and function signatures but reads and writes Supabase; the Notion database is no longer used. Deleting an item sets `archived_at`

**Decision: Teacher's work is added only through the Coach chat (or its Today tile), never as a plain Library item** (2026-12-22)
- Alternative: let Practice items add an item with source Teacher
- Reason: the owner wants every assignment broken down by the coach (notation, keys, smaller chunks) and confirmed before it saves; a plain Library item has no key plan
- Implication: the Practice items page no longer offers Teacher as a source (older Teacher items keep theirs), and POST /api/inventory refuses one

**Decision: Everything to practise is added in the Coach chat, broken down, and confirmed before it's saved** (2026-12-22)
- Alternative: keep three ways in (chat breakdown, the Teacher's work tile's box, a plain add in chat) plus Add item on Practice items
- Reason: the owner asked for one way in: type it in the Coach chat, the coach breaks it down, then it's stored. They chose that their own practice is saved as a Practice Log item that can become a goal, not as teacher's work
- Implication: the chat's plain `add_practice_topic` tool, the tile's Add box and Practice items' Add item are gone (editing and deleting stay). The breakdown card asks "My own practice" or "From my teacher" (guessed from the words). Teacher's work saves as an assignment as before. Your own saves as an item with `breakdown` (jsonb): when planned it becomes one card per key with notation, at most 3 keys a session, unplayed keys first, and its cards count toward the item when logged. After saving, the chat asks "Make it a goal too?"

**Decision: End-to-end tests run against the Vercel preview with a fake backend in the browser** (2026-12-18)
- Alternative: let the tests use the preview's real Notion, Supabase and Claude
- Reason: previews share production's data, so a test that logs a session or adds an item would write into the owner's real Practice Log and streak, and Claude answers differ run to run. The owner asked for every flow to be tested on every PR, before it goes live
- Implication: Playwright (`e2e/`) answers every `/api` call from `e2e/support/mockApi.ts`; only sign-in and the 401 checks use the real server, read-only. Flows are listed in `FLOWS.md`. `.github/workflows/e2e.yml` runs on each finished jazzcoach preview (needs the `E2E_APP_PASSWORD` and `VERCEL_AUTOMATION_BYPASS_SECRET` repo secrets). A test fails on any red console error or an API call the fake backend doesn't know

**Decision: One card per broken-down item, not one per key** (2026-12-22)
- Alternative: one session card per key (12 keys = 12 one-minute cards)
- Reason: the owner found a plan of 17 cards, 12 of them "1 b3 5 6 b7 · <key>", too much upfront; they asked to consolidate into the practice item
- Implication: teacher's work and your own breakdowns get one Technique card per item ("1 b3 5 6 b7 · 12 keys", or the key names when 3 or fewer) with today's keys on it. The session player steps through them (Previous/Next key, or tap a key), each with its notation. When logged, the card is written as one play per key (`expandKeyCard`), so key coverage and "missed keys roll forward" work as before. If the session has less room, keys are trimmed off the end and roll forward. Also fixed: notation now shows on these cards (the reference panel had been hidden for app-made cards)

**Decision: Learn tunes from the studio recording; the coach's guesses are about that recording** (2026-12-22)
- Alternative: keep Haiku guessing the tune's usual key from the video title, whatever the video is
- Reason: the owner asked for rules so the details match the exact recording, and to find studio recordings where possible
- Implication: "Add from YouTube" asks Haiku for the key, feel and time signature of that artist's recording (blank if it only knows the usual key) and whether the video is live, a cover or a lesson. Unless the video is a label's studio upload (a "<Artist> - Topic" channel), it searches YouTube for that artist's studio upload of the tune and offers "Use the studio recording". Haiku still can't hear the audio, so its fields stay marked as guesses until you change them

**Decision: No Teacher's work tile on Today; it is listed in Library › Practice items** (2026-12-22)
- Alternative: keep the tile on Today (without its Add box)
- Reason: the owner asked for teacher's work to be removed from the home page; every item should be visible in the Library and added only through the Coach chat
- Implication: the list of active assignments (notation, today's keys, Done, Remove) moved below the Practice items list. Today shows only the plan, goals and progress

**Decision: The board's Proposed flows: one planning pass, mic-scored keys, optional rating, weak spots and the weekly review by themselves** (2026-12-22)
- Alternatives: keep Opus proposing and Haiku picking; keep the 1–5 rating required and Clean/Missed as taps; ask before adding quiz weak spots; run the weekly review only on demand
- Reason: the owner's answers on the "How the jazz coach works" board. A slower single Opus pass is fine with a loader; the mic should listen whenever Play is on; a key is done at 9 of 10 notes right at goal tempo on two different days; the rating stays but is optional; weak spots go in by themselves; the review must be ready well before the lesson
- Implication: the coach gets `get_practice_items` / `propose_plan` (checked like its other proposals) and plans in its pre-session run (45 s limit; Haiku is only the fallback). Pattern coach Play counts in, listens and scores each run (`src/lib/runScore.ts`); Clean/Missed stay for when the mic can't hear. An unrated item keeps its last rating. The most-missed quiz card (2+ misses) is a 3-minute Technique card. A Vercel cron runs the review on the morning of the lesson into `weekly_reviews`; Today shows it for two days. The cron needs a `CRON_SECRET` env var on the jazzcoach project.

**Decision: Schibsted Grotesk throughout, on one five-size scale** (2026-12-22)
- Alternative: Besley titles with Public Sans text (score cover), Newsreader throughout (concert programme), or keep SF Pro / Inter
- Reason: the owner asked for type that doesn't look like every AI-made site, compared the three on the real Today and practice screens, and picked this one. Bold, tight titles sit closest to the jazz posters on their mood board
- Implication: `globals.css` maps Tailwind's `text-*` names to 14/17/20/24/29 (17px × 1.2) plus 42 for the practice topic and big numbers; `text-sm` and `text-base` are both 17px. Badges are sentence case, not spaced capitals. Secondary text, blue, red, green and orange were darkened in light mode (and button text is ink on blue in dark mode) so text passes 4.5:1. The practice bar is taller so the timer and tempo can be read from the stand

**Decision: A tune's Melody / Backing / Improv stage is a label read off the ladder, not stored** (2026-12-22)
- Alternative: drop the stage and show only the ladder; or keep storing it separately (in the item's Pattern field)
- Reason: the owner picked "keep it as a label worked out from the ladder" so the two can't disagree
- Implication: `stageOf` in tuneLadder.ts: Melody until Sing and Melody by ear are done for every part, Backing until Roots, Guide tones, Arpeggios, Over the recording and Other keys are done, then Improv. Shown on the tune player ("Backing stage · 9 of 22 done") and in the goal's next step ("Melody · Next: …"). The old `/api/tunes/stage` route is unused and marked so; deleting it waits for the owner's OK
- Follow-up (2026-12-22): the owner OK'd deleting the unused `/api/tunes/stage` route; removed

**Decision: Less text in every widget, and goals as a strip of chips** (2026-12-22)
- Alternatives: keep the explanations behind an info icon; keep the three wide goal tiles
- Reason: the owner asked for a cleaner look, then for goals as a thin strip of chips for all goals with smaller thumbnails
- Implication: lines that explained a feature, repeated a title or described a picture are gone (rule in `CLAUDE.md` › UI Conventions › Words). Goal chips show the cover, name and progress line; the next step, listening count and full plan are in the goal sheet. The Adaptive coach switch moved from Today to the Coach panel

**Decision: Goals above the session on Today, and the session's actions side by side** (2026-12-22)
- Alternative: keep the session first with Regenerate as a small link in the tile's corner
- Reason: the owner asked for goals on top at the same thin size, the tile called just "Session", and Start session and Regenerate next to each other
- Implication: active goals share the strip's width, with a larger cover, a progress count and a tint (no outline) for today's focus. Start is the only filled button; Regenerate is the same height in grey, icon-only on a phone. A half-done session shows Start over in the same row
- Follow-up (2026-12-22): the owner asked for a max width on each goal; active goals now stop at 320px instead of filling the row

**Decision: The login cookie holds a signed token, and wrong guesses are slowed and locked out** (2026-12-18)
- Alternative: keep storing APP_PASSWORD itself in the cookie with no limit on guesses
- Reason: a live-app security check found the cookie held the password for a year and nothing stopped repeated guesses; anyone who guessed it could run up the Claude API bill. The owner chose to fix it along with the Next.js upgrade
- Implication: `src/lib/auth.ts` signs a fixed label with the password (HMAC-SHA256) and the middleware compares in constant time. Changing APP_PASSWORD signs everyone out, and the upgrade signs out existing devices once. A wrong password waits 1 s; 5 wrong tries from one IP lock it for the rest of 15 minutes. The count is in server memory, so it is best-effort on Vercel (per instance, reset by a cold start)

**Decision: Set the app font on `<html>` directly, with a fallback inside the variable** (2026-12-22)
- Alternative: keep only `var(--font-schibsted), system-ui, sans-serif`, and clear `.next` whenever the font looks wrong
- Reason: the owner's localhost showed Times. After a pull, the Next 16.2.7 dev server can keep serving the old compiled `globals.css`, which names a font variable the new `layout.tsx` no longer defines. CSS then ignores the whole `font-family` line, including `system-ui, sans-serif`
- Implication: `layout.tsx` puts `className` as well as `variable` on `<html>`, and every use is `var(--font-schibsted, system-ui)`. If other styles look old after a pull, delete `.next` and restart. Familjen Grotesk was tried on a branch and dropped: the owner had only seen the Times fallback, so Schibsted Grotesk stays

**Decision: "Today" on the server is the browser's day, sent as a time-zone cookie** (2026-12-21)
- Alternatives: fix the app to one time zone; have every API call send its date
- Reason: Vercel runs in UTC, so in the evening, US time, plans, goal focus, key recaps and tune reviews were worked out for tomorrow. A cookie reaches every API route without each call having to remember it, and follows the owner when travelling
- Implication: API routes use `userDay(req)` from `src/lib/dates.ts`, never `new Date().toISOString()` for a day. Saved timestamps are placed on a day in the same zone. The Thursday review cron has no browser, so it uses UTC; at 15:00 UTC that is the same date in the US

**Decision: Adaptive coaching is always on, with no switch; no Quiz button in the Coach panel** (2026-12-22)
- Alternative: keep the switch, on Today or in the Coach panel
- Reason: the owner asked to remove both from the coach chat. Any single coach change can still be undone on the plan card, and Quiz has its own tab
- Implication: a browser that had saved the switch as off now gets the coach too. `?coach=off` stays on the plan route as the baseline the tests compare against

**Decision: On a phone, the session is a bar at the bottom of Today** (2026-12-22)
- Alternative: keep the full Session tile in the page, under the goals
- Reason: the owner asked for a bottom bar that starts the session or expands to show the details
- Implication: below 640px `SessionBar.tsx` replaces the tile; its sheet renders the same content (`sessionBody` in `PracticeApp.tsx`), so a change to the tile shows in both. iPad and laptop are unchanged
- Follow-up (2026-12-22): the owner asked for Today, Library and Quiz at the bottom too. On a phone the tabs sit under the session bar on Today, and alone on Library and Quiz; the top bar keeps the name, Coach and theme
- Follow-up (2026-12-22): the owner sent a screenshot of the Claude app's bottom bar and asked for that styling on mobile: the session is a floating capsule with round buttons, the tabs are icons only with a soft grey pill on the current one, and the page fades out behind instead of a line. The capsule and pill are `rounded-full` on purpose

**Decision: A tune's cover plays a snippet; the full player opens only in a session** (2026-12-22)
- Alternative: keep the "Open player" button in the tune's details; or keep the cover on screen with only the sound playing
- Reason: the owner asked to remove the button and play a snippet from the album art instead. The recordings come from YouTube, whose terms need the video to stay visible, so it takes the cover's place while it plays
- Implication: `TuneSnippet.tsx` plays about 30 seconds from the first head (`src/lib/tuneSnippet.ts`), the album's own recording first. Play shows on hover, and always on touch screens. The tune ladder is reached from a session's Play along tab

**Decision: The snippet's Play and Stop sit below the cover, not on it** (2026-12-22)
- Alternative: Play over the cover on hover (always shown on touch), the first version
- Reason: the owner asked for both below the album art
- Implication: one button in `TuneSnippet.tsx` that changes from Play to Stop in place; it is always visible, on every device

**Decision: On phones the covers take the full width** (2026-12-22)
- Alternative: keep the shelf inside a padded card, and the opened tune's cover at 256 px, as on larger screens
- Reason: the owner found the album art too small on mobile, with too much padding
- Implication: below 640 px the Tunes shelf has no card around it, and an opened tune's cover fills the sheet, capped by the screen's height so Play stays visible. iPad and laptop are unchanged

**Decision: The mic scores teacher's work and the tune steps whose notes are known** (2026-12-22)
- Alternative: listen while the YouTube recording plays, and score every tune step
- Reason: the mic hears the recording's bass and horns as well as the sax, so it would credit notes nobody played. The melody isn't in the data, so Sing, Melody by ear and Over the recording have nothing to compare with
- Implication: a scored tune run uses the click at the recording's tempo (times the chosen speed) with the video paused. A clean run counts on that part's tempo ladder; "Got it" stays the owner's call. Teacher's work uses the pattern coach's rules (9 of 10, tempo held, two days) in eighths up to 100 BPM, saved in `pattern_progress` under the pattern name "assignment" (the owner's choice: a clean day on one device counts on the others)

**Decision: On small screens the Foundations menu is a dropdown on the concept's name** (2026-12-22)
- Alternative: a panel sliding in from the left, on the laptop too or on small screens only (both built, then dropped)
- Reason: on a phone the long menu pushed the concept far down the page. The owner wants the page to focus on the content, asked for the change on mobile only, and chose a dropdown after trying the panel
- Implication: below 1024px (phone, upright iPad) the concept's name opens the menu below it (`ui/popover.tsx`), and picking a concept, Escape or a tap outside closes it. From 1024px the menu stays beside the concept

**Decision: The pre-session check flags what's missing and never changes the plan** (2026-12-22)
- Alternative: swap out items with no notation, sheet music or video, or block Start until they're fixed
- Reason: the owner asked to know which items need them before the session; an item can still be worth playing from a book on the stand
- Implication: rules in `src/lib/materials.ts`, shared with the session player so the two can't disagree. What an item needs is judged from its concept, tune or name, so "Not needed" clears a wrong flag (remembered in the browser, not the database)

**Decision: Friends sign in with Google, from an invite list, and the database keeps their data apart** (2026-12-22)
- Alternatives: email links or passwords; filtering by owner in each of the app's queries
- Reason: the owner approved Google-only sign-in for a few invited friends. Supabase's built-in email only reaches its own team. Rules in the database can't be forgotten by a new query; a filter in the app can
- Implication: replaces the shared password (`APP_PASSWORD`). `src/lib/supabase.ts` runs each query as the signed-in person; the service role key is only used by the weekly review, for one person at a time. An account is refused unless the email is in `invites`. The owner's existing data moves to their account at first sign-in
- Goes live in two parts: `20261224_people.sql` before the deploy (the old app keeps working), `20261225_people_required.sql` after the owner has signed in once
- Uploads are private now, one folder per person, opened through `/api/files`

**Decision: The app is called Blue Bridge everywhere a person can see it** (2026-12-22)
- Alternative: rename the hidden `jazz-coach:` keys that browsers store too
- Reason: the owner asked for the new name wherever possible. Nobody sees the stored keys, and changing them would lose saved sessions and settings
- Implication: package, docs and prompt titles say Blue Bridge. The test workflow accepts previews under the old and new Vercel names; rename the Vercel project only once that is on `main`, or the required check stops running on open pull requests

**Decision: The Coach chat is remembered on the device, one conversation a day** (2026-12-22)
- Alternative: keep it in the database, so it follows the owner from laptop to iPad
- Reason: the owner chose per device for now; it needs no change to how data is stored
- Implication: `src/lib/chatStore.ts` holds the conversation outside the panel and saves it through `personStorage`

**Decision: The coach's questions come with answers to tap, the last one your own** (2026-12-22)
- Alternative: let the chat model choose when to offer buttons
- Reason: the owner asked for buttons. Left to itself the chat model tends to ask in plain text, so when an answer ends in a question the app asks for the likely answers separately
- Implication: one more small Claude call after a question. If it fails, the question can still be answered by typing

**Decision: A plan change is checked before the card and again on Accept** (2026-12-22)
- Alternative: trust the item names the chat model gives
- Reason: a name that didn't match exactly showed "Applied to today's plan" while nothing changed
- Implication: rules in `src/lib/planChange.ts`; a change that can't be made says why

**Decision: The session's cards stay in one row and scroll sideways** (2026-12-22)
- Alternative: wrap onto a second row (as before)
- Reason: the owner asked for a horizontal scroll when the items don't fit the screen
- Implication: cards share the width down to 13rem each, then the row scrolls. The same in the phone's sheet and in the recap after a session

**Decision: The tune player in a session has three groups: the step, the reference, the controls** (2026-12-22)
- Alternative: keep the bands (step, chart, recording, transport, form) and only restyle them
- Reason: the owner found the view unorganized. Play buttons sat in three bands, the loop picker was the furthest from Play, and the chart and recording were apart. Music apps such as Logic keep playback controls in one fixed bar, and Soundslice moved its scattered controls into one always-visible bar. Nielsen Norman Group's advice is to group by closeness first and add borders only where needed
- Implication: one controls panel holds the form (as the timeline you loop on), play, speed and mic scoring. From tablet size it stays docked above the practice bar; on phones it comes before the chart. The chart and recording sit side by side when there's room. "Stand view" is gone: the chart is always large, and "Larger video" enlarges the recording. From tablet size the Coach button moves into the practice bar's free space so it doesn't cover the controls

**Decision: The short-timer question takes the place of the practice bar** (2026-12-22)
- Alternative: keep it as an amber box at the top of the page
- Reason: the owner asked for it in the bottom bar. It answers a button pressed there, and the box could be off screen after scrolling
- Implication: while it's open there's no timer, metronome or Done, and a running metronome stops. Keep practicing sits where Done was, so a double tap can't log minutes by accident

**Decision: In the tune view the changes are on the left, and the video and every control on the right** (2026-12-22)
- Alternative: the controls panel docked along the bottom, with the video beside the chart (built first, the same day)
- Reason: the owner asked for the video, playback, loop, repeat and section controls together on the right after seeing the docked panel on localhost
- Implication: replaces the docked panel from the decision above. The right column stays in view while a long chart scrolls. On an upright iPad the chart has two bars a row, to leave the column room. Phones stack: step, player, chart

**Decision: In the tune view the video is on the left too, and only the controls are on the right** (2026-12-22)
- Alternative: the video at the top of the right column (built first, the same day)
- Reason: the owner asked for the video on the left after seeing it on localhost. What you look at is now on one side and what you tap on the other
- Implication: replaces the video's place in the decision above. With room, the step sits beside the video so the changes start no lower. On an upright iPad they stack: video, step, changes. Without the video, the controls for a synced recording fit an iPad held sideways without scrolling

**Decision: In the tune view the video and its controls are on the left, the step and the changes on the right** (2026-12-22)
- Alternative: the video on the left with the changes, and only the controls on the right (built first, the same day)
- Reason: the owner asked for it after seeing that on localhost. The controls sit right under the video they act on, and the instruction sits right above the notes it is about
- Implication: replaces the two layouts above. The left side is 3 parts to 5 on a laptop or a sideways iPad, which keeps four bars a row, and half on an upright iPad. The left side stays in view while a long chart scrolls. "Larger video" makes the sides equal

**Decision: The tune player's controls sit on one grid, all one height** (2026-12-22)
- Alternative: size each button to its label and let rows wrap
- Reason: the owner said the button sizes looked weird. There were five heights (25 to 40 px), edges that didn't line up, and buttons with no outline that read as plain text
- Implication: 40 px high (44 on touch), in halves; the form's parts are equal quarters, so their width no longer shows their length (the bar marks under them do). Play is the only filled button, a mode that is on is grey, and the part you're on is tinted. "Call and response" is shortened to "Call & response" to fit half a phone

**Decision: A tune's cover is the first album on which its artist released it, and its tile names the artist** (2026-12-22)
- Alternative: the album the app's recording comes from, often a later compilation (before); the composer or key under the title (before)
- Reason: the owner asked for the debut album, and for the artist's name every time instead of sometimes the scale
- Implication: covers in `tunes.json` can be older than the recording that plays (Watermelon Man shows Takin' Off, 1962, and plays the 1973 take). Tunes first out on a 78 show the first album with a cover image, or the 78's label. Composer and key stay in the tune's details. Search finds artists too

**Decision: On a tune, Sheet music takes the chart's place and nothing else moves** (2026-12-22)
- Alternative: a separate, centred view for the sheet, as other items have
- Reason: the owner asked for the same layout when moving between Play along and Sheet music
- Implication: both tabs share one player, so the recording keeps playing while you read. The sheet is as wide as the right column, and a tap opens it as wide as the screen (on every item). On a phone the sheet comes first, so the tab you tapped shows something

**Decision: The sign-in page uses Google's own button design** (2026-12-22)
- Alternative: the app's blue button; Google's ready-made script button
- Reason: the owner asked for the approved button. Google's script signs people in another way (a token in the page), which would need more setup and replace the working sign-in
- Implication: `src/app/login/page.tsx` follows Google's branding rules for a custom button instead of the app's style. The logo is loaded from Google, so it stays the current one

**Decision: Each person has one saxophone, and the code asks for it instead of being passed it** (2026-12-22)
- Alternative: hand the instrument to every function that names a key; a second copy of the tenor data
- Reason: the app stores concert keys and shows written ones, so only the shift, the sounds and the mic's lowest note differ. Dozens of functions name keys, and one forgotten argument would show alto notes to a tenor player
- Implication: `src/lib/player.ts` holds who is playing. The browser sets it once; on the server a route that names keys must be wrapped in `withPlayer` (`playerServer.ts`), and a test fails if one isn't. Written fingerings, ranges and key order are the same on both

**Decision: Each friend's use of Claude stops at $5 a calendar month** (2026-12-22)
- Alternative: daily counts (3 plans, 40 chats), planned earlier
- Reason: the owner asked for a $5 cap. Counts don't bound the cost, because a chat can cost ten times another
- Implication: every Claude call goes through `src/lib/spend.ts`, which records its cost in `coach_usage`. At the cap the chat and coach stop with the date they're back, and the plan is built without Claude. The owner's account is recorded, not capped. The record can be added to but not changed or deleted by the person

**Decision: The weekly review is written before each person's own lesson** (2026-12-22)
- Alternative: one job at a fixed hour, or a paid Vercel plan with hourly jobs
- Reason: Vercel's free plan runs a job once a day, some time within its hour
- Implication: two daily jobs (10:00 and 15:00 UTC). Each writes the review for people whose lesson comes before the next job, so it is always ready, at most about 20 hours early. No lessons: Monday morning

**Decision: Settings live in one account menu** (2026-12-22)
- Alternative: a settings page; dark mode staying in the header
- Reason: the owner asked for one menu with log out, dark mode, instrument, lesson day and time, and anything else that affects how the app is used
- Implication: it also has the name and practice days a week. That number was 6 on Today and 5 in goal plans; it is now one number, 6 until changed. Instrument and lesson wait for Save, because a new instrument means a new plan

**Decision: The session's time bar has one gap size and a faint glow** (2026-12-23)
- Alternative: wider gaps between the four parts than between items in a part (as before)
- Reason: the owner asked for even padding and a subtle glow that bleeds out from the bar
- Implication: colour alone marks the parts; the cards below still name them. 4px between segments, 20px around the bar. The glow is a blurred copy of the bar, so it takes each segment's own colour
- Follow-up (2026-12-23): the owner asked for the glow to be very subtle, so it's at 25% in light mode and 35% in dark

**Decision: A tune's video is made ready when the tune opens, not when Play is pressed** (2026-12-23)
- Alternative: load it on the click, as before; or start it muted
- Reason: the owner heard nothing on some tunes. The owner uses Safari (the likely cause, not confirmed), which only lets a page start sound from inside the click, and loading took longer than that
- Implication: opening a tune loads YouTube's player under the cover, even if you never press Play. Recordings that only play on YouTube are skipped before the click. Stop makes the same video ready again

**Decision: A snippet that can't start by itself says to press play on the video** (2026-12-23)
- Alternative: start it muted, or start another recording
- Reason: some tunes looked broken. Browsers (Safari above all) can refuse sound that a page starts; the video then sat silent with no explanation
- Implication: a line appears when YouTube reports the block, or 3 seconds after Play when the video is ready but neither playing nor loading. Errors outside the known list (e.g. 153) also move on to the next recording and are shown, no longer ignored
- Checked 2026-12-23 in YouTube's player: 325 of 376 recordings play outside YouTube, 51 don't (error 150); only Manteca has none that does

**Decision: Manteca plays RCA's own upload, without synced timings** (2026-12-23)
- Alternative: keep the blocked upload the timings were made for, or shift its timings to fit
- Reason: the blocked one was the tune's only recording, so nothing played. The new one is the same orchestra's RCA recording, but 3 seconds shorter, over the limit for trusting the old timings
- Implication: Play along uses approximate timing for Manteca. The snippet starts at 35 s, an estimate from the old timings (`melodyAt`)

**Decision: The short-timer question offers only Skip and Keep practicing** (2026-12-23)
- Alternative: keep "Log the planned N min" for a timer that missed your practice
- Reason: the owner asked for just the two choices in the bottom bar
- Implication: an item with under 30 seconds on the clock can't be logged; only time on the timer counts

**Decision: In a session, Coach sits at the top beside Exit session** (2026-12-23)
- Alternative: the floating button in the bottom bar
- Reason: the owner asked for it. The bottom bar now holds only practice controls, and Coach is in the same corner as on the main screens
- Implication: the button scrolls away with the top of the page on a long item, as Exit session does

**Decision: A session item reads left to right, on one screen** (2026-12-23)
- Alternative: the centred column, with title, tabs and headings above the notes
- Reason: the owner: "feels unoptimized", "I don't have to scroll too much". The item number, Coach and Exit session move above the session strip
- Implication: `itemLayout.ts` holds the grid; what to do and the keys go left, the notes and their controls right. A phone still scrolls

**Decision: The drill's controls say who plays, and there is one tempo** (2026-12-23)
- Alternative: Play, Clean, Missed and Hear it in one row, with a second tempo on the metronome
- Reason: the owner found them confusing. "Score me" is you playing, "Hear it" is the app; Clean and Missed sit under "Mark it yourself". The metronome shows and clicks the drill's tempo
- Implication: changing the metronome changes the tempo you're scored at. How a run is scored is unchanged

**Decision: No Notation tab beside the pattern coach** (2026-12-23)
- Alternative: keep both
- Reason: the same item twice, and the tab had no sound or scoring. The owner agreed
- Implication: items with only notation, and teacher's work, keep theirs

**Decision: Sheet music only on a teacher's item or a song you added** (2026-12-23)
- Alternative: on every item
- Reason: the owner asked. The app writes out the rest
- Implication: attached sheets still show everywhere; the pre-session check stops asking for sheets elsewhere

**Decision: Titles show the written key, stored titles stay concert** (2026-12-23)
- Alternative: rewrite the stored titles
- Reason: only the player's key is shown, but the notation and the coach read the stored one
- Implication: use `shownTitle()` wherever a practice item's title is displayed, never on one that is saved or parsed

**Decision: A tune's practice items start in the tune's key** (2026-12-23)
- Alternative: the 12 keys easiest first for every item
- Reason: the Autumn Leaves II–V–I started in C and G; the key the song uses (C# minor on alto) came near the end. The owner agreed
- Implication: the tune's key leads until it's learned, then the others follow as before. Skill goals and other items are unchanged, and so is saved progress

**Decision: Five fixes from the practice-screen critique** (2026-12-23)
- Alternative: leave them until after PR 46
- Reason: a quiz weak spot asked for notes it didn't show; "Bb blues scale" sat over a G blues scale; an attached page filled a third of its box; a phone's bottom bar took 35% of the screen; a sideways iPad hid the tune's lower controls
- Implication: the plan sends a weak spot's `notes`; `shownTitle()` also covers titles that are only a scale, arpeggio or II–V–I in a key; `SheetPage` shows a tall page as two halves on a wide screen; the `short:` variant is for wide, low screens

**Decision: Every drill control sits on the left, only the notes on the right** (2026-12-23)
- Alternative: the controls under the notes (the first version of the two columns)
- Reason: the owner asked for it after seeing the first version
- Implication: `DrillControls` is laid out for a narrow column. Two columns start at an upright iPad; attached pages and videos stay under the words there, for width. Key names in the plan's words are left out beside the pattern coach, which shows them live

**Decision: Every tune gets sheet music written by the app, matched to the recording** (2026-12-23)
- Alternative: fetch scans or fake-book pages from the web
- Reason: the owner asked for the sheet closest to the recording. Most standards are still in copyright and friends will use the app, so only songs published in the US by 1930 show their melody (11 of 143, from OpenEWLD). The rest get the recording's chords with a guide-tone line, and a link to a licensed sheet
- Implication: the sheet follows the chosen recording's key and chords. A page the owner attaches wins, on every card for that tune. Nothing new is stored: melodies live in `data/tunes/melodies.json`. Check a song's publication year before adding one

**Decision: The tunes catalog is in the key of the recording the player opens with** (2026-12-23)
- Alternative: keep the lead-sheet keys and shift every title, drill and label by a stored amount
- Reason: Autumn Leaves drills showed C# minor on alto (corrects the "tune's own key" entry above), but Bill Evans plays it in E minor on alto. Seven tunes differed: Autumn Leaves, Bye Bye Blackbird, Don't Get Around Much Anymore, Grandpa's Spells, Lullaby of Birdland, On Green Dolphin Street, Summertime
- Implication: `matchRecording()` in `recordingKey.ts` is the one place that reads a recording's key; `tests/recordingKey.test.ts` fails if a tune drifts from its recording. Six tunes match too poorly to tell and are listed there. The four Autumn Leaves items made in the old key are read in the new one in `notion.ts`; their rows aren't changed

**Decision: Whatever changes the notes sits right above them** (2026-12-23)
- Alternative: every control on the left (the version before)
- Reason: the owner asked for it, with the 12-key switcher as the example
- Implication: the key switcher, Next key, the Notation/Sheet music tabs and Replace image are at the top of the right column; tempo, Score me, Hear it, loop and Mark it yourself stay left. The tune player keeps the layout the owner chose. `AssignmentCoach` stays mounted from key to key, so the switcher keeps the focus

**Decision: The Coach reads and says titles in the written key too** (2026-12-23)
- Alternative: give it the stored concert titles and ask it to convert
- Reason: the chat, the daily plan and the weekly review were given "G minor II–V–I" for an item an alto player sees as E minor, so the Coach could say the wrong key
- Implication: everything sent to them goes through `shownTitle()`; names it sends back are matched the same way (`findByName(…, shownTitle)`), and cards still carry the stored title. `get_practice_items` adds `concert_key`, since `propose_plan` takes concert keys

**Decision: The melody can be written out from an audio file you own** (2026-12-23)
- Alternative: import parts made in JamReady, or take the sound from the YouTube video (its rules forbid that)
- Reason: 132 of 143 tunes only had a guide-tone line. The owner chose our own transcriber, from files the owner owns. Two open models (MIT) find the saxophone and its notes; the bar times and chords the app already has put them on the page
- Implication: the models need Python and PyTorch (6 GB installed on Linux, not measured on a Mac), so they run beside the app (`transcriber/`) and `TRANSCRIBER_URL` turns the button on; the live site doesn't have it. The file is read in the browser and only the chosen chorus is sent. Works best where a saxophone plays the melody. Results are a draft to fix, not a finished sheet
- Not saved: a refresh clears it. Keeping melodies would be new stored data, so the owner decides first

**Decision: One set of buttons for the whole app** (2026-12-23)
- Alternative: fix the odd ones screen by screen
- Reason: the owner asked for a consistent treatment. Second actions were grey in some places and outlined in others, and grey also meant "on". A picked key was black, blue, tinted or grey depending on the screen, and heights ran from 26 to 56 px
- Implication: four looks (blue, outlined, quiet, red) in three heights, one blue tint for "on", a green check for "done". The grey `secondary` look and the `xs` size are gone. This replaces "a mode that is on is grey" and the solid blue for a learned part in the tune player. The rules are in `button.tsx`; `Segmented` and `Stepper` replace the hand-made copies

**Decision: The timer and metronome are one pair, without boxes** (2026-12-24)
- Alternative: keep the two bordered boxes and only enlarge the text
- Reason: the owner asked for both to be better. The numbers were 24px in a box in a bar, the beat was four 6px dots, and the solid blue Pause competed with Done
- Implication: `PracticeModule` is a toggle, a 42px readout and a line under it: time filling up, or one segment per beat. Running is the blue tint, a paused clock is grey. 4/4 isn't written (the segments show it); other time signatures and subdivisions are. Any `Stepper` keeps stepping while you hold it. The bar goes to two rows by its own width, so opening the Coach no longer squeezes it

**Decision: Melodies you write out are saved** (2026-12-23)
- Alternative: keep them only until a refresh (the first version)
- Reason: the owner said yes to storing them, since fixing the notes takes work
- Implication: new table `tune_melodies` (`20261227_tune_melodies.sql`), one row per person, recording and chorus, visible only to that person. Notes only, never the audio. Every fix saves at once. A saved melody also shows, and can be fixed, on the live site and iPad, where writing one out isn't available

**Decision: A drill shows only what you need at the stand** (2026-12-24)
- Alternative: keep the reason, the pattern's name, keys learned, best tempos and Clean / Missed always on screen
- Reason: the owner asked how to cut the content after a design review. Two headings named one drill, "in E" read as E major, and the blue instruction looked like a link
- Implication: `DrillHead` holds the title in the key you're on (`drillTitle`), the tune, and one plain line to play. The why and the keys learned are behind its info button; "New best" shows only after a run that beats it; Clean and Missed open from Mark it yourself, or by themselves without a mic. "Eighths" stays, because the staff draws every note as a quarter. Teacher's work uses the same panel. The planner is asked for instructions of 12 words at most

**Decision: Exit session asks in a pop-up** (2026-12-24)
- Alternative: the amber notice at the top of the page (the version before)
- Reason: the owner asked for it
- Implication: the clock waits while the pop-up is open, since it covers the timer. Closing it any way keeps practicing, so it has no Keep practicing button (the owner). The buttons are "Log session" and "Discard session" (the owner). Exit always asks, even with nothing to log yet (then Log session is off): at first it left at once with under 30 seconds practised, and the owner took that for a bug

**Decision: The weekly review shows only in the Coach panel** (2026-12-24)
- Alternative: keep it on Today for two days before the lesson, as built on 2026-12-22
- Reason: the owner saw the first automatic one and asked for it off the homepage
- Implication: Today never shows a review. The Coach panel keeps the latest one, with Apply and Skip, for 7 days

**Decision: Every warm-up has a built-in tuner** (2026-12-24)
- Alternative: a separate tuner app, as the exercise text assumed
- Reason: the owner asked for the note's name and a graphic for sharp or flat on the long tones screen, then on all warm-ups
- Implication: the note is the written one for your horn, A = 440, and within 5 cents is in tune. The mic starts with a tap the first time, then by itself on that device. Nothing is recorded or saved

**Decision: Score me shows what the mic hears; you mark a run only when the mic got it wrong** (2026-12-24)
- Alternative: a one-line "Listening…" with a small level bar, and Clean / Missed always one tap away under Mark it yourself
- Reason: the owner asked for more visual feedback, only the keys (no Next key), Hear it and Loop at the top right of the notation, and marking only after Score me
- Implication: `RunView` shows the count-in, the note heard, the sound, and one bar per note (green heard, outlined missed). A run called a miss asks "Mic got it wrong?" and Count as clean takes the miss back; one it couldn't hear asks "How did it go?"; a clean run asks nothing. "Add a key" shows once today's keys are clean. Space marks a run clean only while that question shows. Replaces "Mark it yourself" in the entry above

**Decision: A session card shows what, for which tune and how long** (2026-12-24)
- Alternative: keep number, part, rating, last played, icons, drag bar, minus, plus and remove on every card
- Reason: the owner asked to cut the cards down. Before playing you want to see what's coming; the rest is for planning or looking back
- Implication: one label per part above the cards, one Edit button for the whole plan, and a tap on a card for the reason, rating and history. An icon shows only for missing material

**Decision: A tune's drills share one card on Today** (2026-12-24)
- Alternative: a card per drill, or one real plan item holding them all
- Reason: the owner noted not knowing how a II-V-I connects to Autumn Leaves, and that the scale should come first
- Implication: `tuneDrills.ts` orders them (scale, chords, major then minor progression, guide tones) when the plan is built and groups them only on screen. Items, minutes and the log are unchanged, so nothing stored changes. Reordering a drill away from the others gives it its own card

**Decision: Each session card has its own bar, and Edit keeps the cards as they are** (2026-12-24)
- Alternative: one bar split by minutes above the row, part labels over the cards, and a card per drill while editing (the version before)
- Reason: the owner asked for bars that match the cards below them, no labels, and the same cards at the same size in both views
- Implication: a bar's width no longer shows the minutes (the card says them); its colour still marks the part. A tune's drills are edited as one: minutes go to the shortest and come off the longest, and removing the card removes them all

**Decision: The log keeps the keys you practiced, not the keys on the card** (2026-12-24)
- Alternative: log every key a card holds, and one key per scale or drill (the version before)
- Reason: the owner opened a few of 12 keys and the log saved all 12, so the plan never brought back the skipped ones. The owner said yes to one entry per key for scales and drills
- Implication: a key counts once it's been open 10 seconds with the clock running (`keysPlayed.ts`); the log screen shows them picked, to correct, and at least one is needed. `session_log` gets one row per key with the minutes shared out; no schema change. A pattern item still counts once toward its own totals. Today's keys start with the skipped ones, then the longest unpracticed (`lastPlayed` in `patternSession`), so a tune's key leads only until you've practiced it. Teacher's work set to every key every session follows the same order (`todayShare`). Older rows stay as they were saved

**Decision: Log session goes straight to Today** (2026-12-24)
- Alternative: "Session saved." on the log screen, with a Done button (the version before)
- Reason: the owner asked for it
- Implication: `LoggedMessage` floats on Today with the items and minutes logged and any pattern step-up, for 7 seconds (12 with a step-up) or until closed. A save that fails stays on the log screen with Retry

**Decision: A tune step shows one task and one main button** (2026-12-24)
- Alternative: keep every control on screen (recording, chorus, loop, form, speed, clean count, call and response, scoring)
- Reason: after a real session the owner didn't know what to do on Autumn Leaves, or which control to press to practice
- Implication: the step's title is the task and one line says how. Only Play is blue, and it names the bars it plays; on Other keys it's Play roots. Speed and Score me stay out; the rest is under More options. "Got it" is now "Mark step done". The recording picker shows on Listen, which needs two recordings

**Decision: A scored run has one clock and one click** (2026-12-24)
- Alternative: the screen timed by the browser's clock and the sound by the audio's, with the count-in starting before the mic was ready
- Reason: the owner found the Score me view confusing, and asked for a countdown and a BPM that holds. The click itself never drifted, but the screen could run ahead of it when the audio started late, and the session's metronome could click over it
- Implication: the count-in waits for the mic, then shows 4, 3, 2, 1. The clicks, the boxes and the times of the notes heard all read the audio clock. The metronome stops and its tempo is locked during a run (`src/lib/micRun.ts`). The line is a box per note with its name instead of bars of different heights. The tempo still steps between runs as before

**Decision: Score me shows one bar and the next, like karaoke** (2026-12-24)
- Alternative: every note of the line at once, as in the entry above
- Reason: the owner asked for one bar with the next one coming up, and never more than two
- Implication: the next bar moves up when its turn comes. After a run only the bars with a missed note stay, the two with the most misses if there are more; a clean run shows none. A bar is what the staff draws as one

**Decision: The practice bar names your note, and the timer sits between Previous and Done** (2026-12-24)
- Alternative: the timer as a 42px readout beside the metronome (the version before), and a tuner only on warm-ups
- Reason: the owner asked for a very simple note widget like the metronome, and for a round timer button whose border shows the time left, with small numbers, on every practice item
- Implication: `NoteReadout` is a note and one marker (left flat, right sharp, green in tune), with no cents or words. It stays mounted across items, so it keeps listening. `TimerButton` counts down the time left; past it, the border is empty and the numbers show how far over. `useTuner` is one switch for the readout and the large warm-up tuner, and `useMicFrames` opens one mic for everything that listens, because a second one silences the first on iPhone and iPad. The mic also hears a recording played out loud
- Follow-up (2026-12-24): after trying it, the owner asked for a squarish timer button and a default state for the mic. The timer has the same height and corners as the buttons beside it, with the icon next to the time (the owner), and its border still empties. With no note, the marker rests grey in the middle and small words say "Mic off" or "Play a note"

**Decision: A goal session ends on a lick** (2026-12-26)
- Alternative: "play something you know", or improvising over a drone (the version before); licks found by the model each day
- Reason: the owner wants the fun part to teach a new lick by a famous player, or a must-know one. A fixed list has notes that were checked; a model would make some up
- Implication: ten licks in `data/licks.json`, easiest first. The notes come from the Weimar Jazz Database's transcriptions (ODbL), with rhythms evened out to straight eighths and barlines placed by ear; "The Lick" is anonymous. Each is a quote of one to three bars. A lick stays for three sessions with 1, 3 and 5 keys. Which one is up is worked out from `session_log`, so nothing new is stored. A tune due for review still takes the slot. The drone moved onto the lick's card. Nothing is scored: the scorer expects notes of equal length

**Decision: The recording keeps playing on every tune step** (2026-12-27)
- Alternative: call and response on by default for Sing and Melody by ear, stopping after every 2 bars (the version before)
- Reason: the owner said the video stopped so often that it never gave a full idea of what to practice. On a fast recording 2 bars last about 2.4 seconds
- Implication: the part plays whole and starts again. Call and response is under More options, off until turned on, and stops after 4 bars, or 2 where those last 4 seconds. "Hear 30 s" is gone, since Play now does that. Two recordings had their first bar missing from the data, so every loop and the chart were one bar late: `scripts/build-timings.mjs` puts it back, and a test checks every recording for it

**Decision: A session has one limit on new things, and stops at 35 minutes** (2026-12-27)
- Alternative: a limit per kind of new thing (keys per drill, added items, teacher's keys) and 30–40 minutes, with the goal's time added on top (the version before)
- Reason: the owner felt worn out by the end of a session. Each limit held, but together they let in about ten new things and 45 minutes. The owner agreed to a lighter mix
- Implication: four new things (`sessionLoad.ts`): the goal has half (a tune's step and one new key across its drills, or a skill's new keys), teacher's keys and added items share the rest. The warm-up isn't counted. Teacher's work is four keys a session, two of them unplayed, so work set to every key goes round in three sessions, and a late assignment no longer catches up in one day. The goal's main item comes before teacher's work. The quiz's weak spot joins only when there's room. A backlog of added items no longer raises their number

**Decision: The ending is always something you know** (2026-12-27)
- Alternative: every session ends on the lick being learned, with 1, 3, then 5 keys (the entry of 2026-12-26)
- Reason: a new lick at the end lands where the owner is most tired
- Implication: a new lick comes before the goal's main item, in one key, in place of that day's new drill key. It then closes the next sessions, in the keys already played, so licks no longer gain keys by themselves. With no lick known yet, the ending is "play something you know"

**Decision: A last 6 in a line stays above the root** (2026-12-27)
- Alternative: read the last 6 of "7 5 3 1 6" as the one below the root (the version before)
- Reason: the owner said it's the one above
- Implication: "-6" is only for a note said to be below the root

**Decision: No fun ending on the day a new lick comes** (2026-12-27)
- Alternative: always end on something you know (the entry above); or move the new lick to the end
- Reason: the owner liked the lick where it was, and didn't need a second fun item that day
- Implication: that session stops at 30 minutes and ends on the goal's main item or teacher's work. The free minutes aren't filled, since the point is a lighter session. A tune due for review still closes it. On other days the lick you know is the ending, as before

**Decision: Every warm-up has written notes** (2026-12-27)
- Alternative: a line of words and the tuner (the version before)
- Reason: the owner wants to be told which notes to play
- Implication: the notes are fixed, two lines each, in `data/routine.json`, and looked up by the warm-up's id, so nothing is stored and plans made earlier have them. They're written pitch between low Bb and high F, the same for alto and tenor. `NotationLine.value` draws whole notes, eighths and sixteenths, and Hear it follows it. The tuner moves under Hear it, on the left

**Decision: The session's buttons say Back and Done** (2026-12-27)
- Alternative: "Previous" and "Done — Next item" or "Done — Finish" (the version before)
- Reason: the owner asked for the shorter words
- Implication: the last item's button reads the same as the others. Leaving the session is still "Exit session", at the top

**Decision: Sing and Melody by ear are guided in short stages** (2026-12-27)
- Alternative: one line for the whole step (the version before), or stages on every step
- Reason: the owner asked for more guidance and scaffolding on tunes, and chose the first steps
- Implication: `src/lib/tuneGuide.ts` holds the stages: listen, the two halves of the part, then the whole. The app sets the bars and the speed, and Next moves on when you decide. Where you are isn't stored, so coming back starts at the first stage. A recording without timings, or bars you chose yourself, keeps the single line. The app has no melody for most tunes, so it can't show the first note

**Decision: Streak is a calendar of this month with stickers** (2026-12-27)
- Alternative: blue squares for the last 28 days (the version before)
- Reason: the owner wants to see which tunes filled the month, and picked each detail from pictures
- Implication: only the sticker shows practice; every past date looks the same and blue means today. One sticker a day, the tune with the most minutes, counting the drills that prepare it; a day without a tune gets a music note. It's worked out from the log and each item's tune when Today loads, so nothing new is stored, and deleted items still count. The month starts empty on the 1st, while the streak number carries on

**Decision: The Streak sticker takes the date's place, with the date in a badge** (2026-12-27)
- Alternative: a smaller white-edged sticker over the corner of a big date (the version before)
- Reason: the owner sent a reference image and picked this from pictures
- Implication: stickers have no white edge and lean both ways. The date sits in a small badge at the sticker's corner, solid blue for today. The weeks are filled out with the neighbouring months' days, faded and without stickers

**Decision: Streak stickers move in three ways** (2026-12-27)
- Alternative: a still calendar; also left out: sound, confetti, and animating the whole month on every visit
- Reason: the owner tried a demo of the three and liked it
- Implication: the day's first logged session drops today's sticker into place and rolls the streak up, once, when today's square is on screen. Tapping a sticker lifts it and opens a card with that day's items and minutes. Stickers push down under a finger and rise under a mouse. With reduced motion everything simply appears. `GET /api/session-log` also returns `dayItems` for the last month; nothing new is stored

**Decision: The Quiz tile is a question you answer there** (2026-12-28)
- Alternatives: the number of cards, the minutes and a Start button (before); a blue note character that asks and reacts (the owner had it removed)
- Reason: the owner found it plain and asked for something fun, like Duolingo's widgets and the streak stickers
- Implication: only short notation questions are asked on the tile; the fun is in the stickers and the key-like answers. The streak moved to the tile's corner, and Open went, since the Quiz tab does that

**Decision: On a phone the session is a vertical list** (2026-12-28)
- Alternative: one row that scrolls sideways, as on iPad and laptop (the version before)
- Reason: the owner asked for it
- Implication: the same cards, stacked, with the part's colour as a bar on the left to keep each one short. The recap after a session stacks too. Dragging in Edit goes up and down

**Decision: Tunes has only search, no filters** (2026-12-28)
- Alternative: search plus era buttons (the version before)
- Reason: the owner asked for it
- Implication: search still finds titles, artists and composers. "Add from YouTube" stays, since it isn't a filter. `era` stays in the catalog data

**Decision: Switching saxophone keeps the sound of tunes and the fingering of drills** (2026-12-28)
- Alternatives: move drill progress so it keeps its sound; mark each session with the saxophone it was played on (needs a storage change, so the owner's yes)
- Reason: a tune has to match its recording, so its written key changes. A drill learned in written G is the same fingering on either horn, so its progress stays with written G
- Implication: a plan made for the other saxophone is made again, unless its session is open. Text already written (assignment notes, goal names, weekly reviews, old chat) and attached pictures keep their old keys

**Decision: The Quiz tile asks listening and theory questions too** (2026-12-28)
- Alternative: only short notation questions, with a Start button otherwise (the first version, same day)
- Reason: with a tune as the goal, the daily set is nearly all listening and chord questions, so the tile almost always showed Start
- Implication: listening plays on the tile and is answered on 12 piano keys. Start remains only for progressions and scale patterns on a staff and for very long answers

**Decision: Each friend's coach stops at $10 a month** (2026-12-28)
- Alternatives: $5 each (before); $10 for everyone together
- Reason: the owner chose it. One small total for everyone would also have stopped the owner's own coach
- Implication: `MONTHLY_CAP_USD` in `src/lib/spend.ts`. The limit in the Claude Console is a separate backstop and has to be higher than all of this together

**Decision: The whole daily set runs in the Quiz tile** (2026-12-28)
- Alternative: one question on the tile, the rest on the Quiz tab (earlier the same day)
- Reason: the owner found the hand-over unclear
- Implication: replaces "The Quiz tile asks listening and theory questions too". A miss doesn't come back at the end in the tile, so five questions make five stickers; its spacing brings it back another day. Try again saves nothing, or one day would move the spacing twice

**Decision: One name per note** (2026-12-28)
- Alternative: both names (C#/Db)
- Reason: the owner asked for one name when possible
- Implication: `NOTE_PAD` in `src/lib/quiz.ts` holds the usual saxophone names. The reading drill keeps both names, since its staff shows sharps and flats

**Decision: Foundations topics are sections that expand and collapse, not filters** (2026-12-28)
- Reason: the owner asked for it
- Implication: several sections can be open at once, so opening one never moves another. The section of the concept you're reading starts open. Searching shows matches from every section, without headers

**Decision: The Quiz tab uses Today's grid at full width** (2026-12-28)
- Alternative: a narrow centred column (before)
- Reason: the owner asked for the same width as the other pages
- Implication: a round is split in two when there's room, question and answers on the left, notes or sound on the right, so nothing is stretched. The type cards no longer open to show their options

**Decision: Hear a listening question before you can answer it** (2026-12-28)
- Reason: the owner asked for it, so a stray tap or a guess doesn't count as an answer
- Implication: applies on the tile and the Quiz tab, to taps, number keys and the horn. It unlocks on the first tap of the speaker, not when the sound ends, and locks again for the next question and on Try again
