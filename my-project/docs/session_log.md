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
- Complete participant profile and CLAUDE.md (Part 3 of homework)
- Connect project to GitHub and make first commit

---

## 2026-06-01 — Session 1 Homework: Participant Profile + CLAUDE.md

**Completed:** Participant profile and personalized CLAUDE.md

**What we built:**
- `docs/participant_profile.md` — full profile with background, goals, project, working preferences
- `CLAUDE.md` — personalized Claude instructions for this project

**Key things captured:**
- 8 years UX design at Dell, e-commerce/shopping experiences
- Technical background: TypeScript, JavaScript, Python, HTML/CSS, Java, C++
- Prefers Socratic guidance — questions over answers, pushed to figure things out himself
- Joined to automate meaningful tasks and focus on what matters across work, life, hobbies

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
