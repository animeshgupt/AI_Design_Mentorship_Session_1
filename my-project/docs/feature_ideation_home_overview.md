# Feature Ideation — Home Screen Overview

*Ideation workflow run on a feature enhancement for the existing Blue Bridge app (not a new project). Original project ideation lives in `docs/problem_definition.md`, untouched.*

---

## problem_statement

Opening the app before practice doesn't answer "where am I at, and what am I doing today?" at a glance. Today's plan only exists after clicking "Generate Today's Brief" and waiting, weekly practice has no target to measure against, and goals are text-only stats (sessions in 14 days, avg rating) that don't show how much time has gone toward them. The home screen should be a 10-second overview — today's session, goals, this week — with a fast path into review-and-start.

## knowledge_domain

Jazz saxophone practice — the existing Blue Bridge app (Notion inventory/Library, Supabase `session_log` + `practice_items` + `goals`, Claude-generated session brief).

---

## current_state

**current_engagement:** Open app → home shows Session Goals card, an empty Session Brief card with a Generate button (or Today's Recap if already logged today), and a Progress card (streak calendar, recent items, goals summary). Click Generate → ~6s wait → review brief → Approve & Start.

**existing_tools:** Streak calendar (days practiced), recent items list, goals shown twice (Ongoing Goals card + goals summary in Progress), Today's Recap, session brief generator, `session_log` already records minutes per item per day.

**current_trigger:** About to pick up the sax and start a session.

**frequency:** Each practice session.

**friction_points:**
- Today's plan isn't visible on open — requires a manual generate + wait
- "Practice this week" is only visible as streak days; no total minutes, no target to compare against
- Goals are text stats, not visual; they show session count + rating, not days and minutes spent toward the goal
- Goal info is duplicated across two cards
- Too much competing for attention relative to the one thing the screen should do: get into a session

---

## desired_state

**success_criteria (10-second glance shows):**
1. **What I'm practicing today** — today's plan already present on open, no generate step
2. **My goals** — visual progress per goal: days and minutes spent toward it, against a time target
3. **My practice this week** — days and minutes vs. a weekly target I set

Everything else (last-session detail, time by item type, slipping items, recent items) is one click away, not on the glance view.

**Fast path into practice:** Review-and-start — plan is shown on home, adjustable, then one Start action into the session player (keep the review step; don't skip straight to playing).

**New supporting pieces:**
- **Settings** tab in the side-rail nav — where the weekly target (days and/or minutes) is set
- **Goal time target** — each goal gets a time target; the app suggests a default based on typical time to reach working mastery of that exercise, user-editable

**expected_impact:** Less friction between opening the app and playing; a clear sense of whether the week and each goal are on track without reading numbers.

**return_loop_vision:** Each session's minutes feed straight back into this week's bar and each goal's progress — so opening the app before the next session shows the effect of the last one.

**constraints:**
- Keep the existing review/adjust step before starting (per user)
- Goal progress stays derived from logged data, never hand-edited (existing guardrail)
- Goals stay pressure-free — targets are user-owned and editable (existing guardrail)
- UI conventions: shadcn/ui components, lucide icons, theme tokens only

**Resolved after Step 1 review:**
- **Second visit after practicing that day:** the same home-screen area shows what was practiced today, and the CTA becomes "Start a new session" (close to the existing `TodayRecap` behavior)
- **Default goal time target:** Claude researches it on the web — one general estimate for how much practice it takes to get an exercise "under your fingers," not a unique number per exercise

---

## assumptions_analysis

### Initial Assumptions Identified
1. Auto-building the plan on open is fine (Claude call + ~6s wait)
2. One general "under your fingers" time target works for every goal
3. A time-target bar motivates rather than pressures
4. Logged minutes reflect real practice time toward goals
5. Three things on the glance view (today, goals, this week) are enough to start a session confidently

### Validated Constraints
- **Review-and-start stays** — the plan is shown and adjustable before Start; no skipping straight into the player
- **Regenerate stays available** on the home screen at all times
- **Goal progress is derived, never hand-edited** (existing guardrail) — any "fresh start" has to come from how progress is counted, not from editing numbers
- **No pressure mechanics** (existing guardrail) — a stalled bar would push toward wanting a reset, not toward practicing

### Flexible Assumptions
- **Plan is built once per day and persisted** — first open of the day builds it from unpracticed + recently added items; later visits that day show the same plan (today it only lives in page state and is lost on refresh, so this needs storage). Library changes made mid-day land in tomorrow's plan; Regenerate covers "I want it now." Risk: the saved plan going stale.
- **One general default goal time target, user-editable per goal** — researched on the web once; it only needs to be a sensible starting point, since the user corrects it per goal
- **Weekly bar restarts every Monday** — this is the "fresh start" the user wants. A manual per-goal "restart from today" was considered and not requested — goals count from creation; parked as a possible later addition
- **Slipping items live one click away** — the user trusts the daily brief to pull in neglected items, so it doesn't need its own spot on the glance view

### Beliefs to Test
- **Timer time ≈ real practice time** — the user mostly accepts the timer's minutes at log time, making it the source of truth; idle time with the timer running would inflate goal and weekly totals. Check after ~2 weeks whether totals feel right.
- **Bars won't feel like pressure** — answered "I guess"; the Monday reset is the mitigation, but the effect of seeing a low goal bar is unknown until lived with
- **The brief reliably surfaces slipping items** — moving slipping items off the glance view leans fully on the model's freshness judgment (already known to fail sometimes, hence `repeatWarning`)
- **A web-researched general "time to under your fingers" number is sensible** — no evidence yet that a single number exists or is credible
- **The first-open wait is acceptable** — auto-generation moves the ~6s wait to app open rather than removing it; unknown whether that feels like friction

---

## solution_hypotheses

### Hypothesis 1 — Dashboard, You Drive
- **Autonomy level:** Level 1 — AI as Assistant
- **What AI does autonomously:** Gathers and summarizes — writes a short "worth looking at" note from logged data (e.g. "Autumn Leaves hasn't been touched in 9 days")
- **Human touchpoints:** User taps Generate when ready; sets goal time targets from blank; sets weekly target in Settings
- **Interaction pattern:** Pull — user opens app, reads dashboard, decides
- **Scope boundaries:**
  - Does: week-vs-target bar, goal bars, last session summary, one AI note
  - Doesn't: pre-build the plan, suggest goal targets, adjust anything
  - Human in loop: every decision

### Hypothesis 2 — Plan Waiting for You
- **Autonomy level:** Level 2 — AI as Collaborator
- **What AI does autonomously:** Builds and saves today's plan on the first open of the day (unpracticed + recently added items); suggests a default goal time target from web research
- **Human touchpoints:** Review/adjust/regenerate the plan before Start; edit the suggested goal target; set weekly target in Settings
- **Interaction pattern:** Draft-and-approve — AI drafts on open, user approves
- **Scope boundaries:**
  - Does: persisted daily plan, week + goal bars, "practiced today" recap with "Start a new session" CTA on later visits
  - Doesn't: build anything before the app is opened; change targets or plan length on its own
  - Human in loop: approves every plan and every target

### Hypothesis 3 — Coach That Runs Ahead *(user's preferred direction — wants all three parts a/b/c)*
- **Autonomy level:** Level 3 — AI as Agent
- **What AI does autonomously:**
  - **(a) No wait:** builds today's plan *before* the app is opened (overnight or at a user-chosen time), so it's ready on open
  - **(b) Catch-up scaling:** sizes the day's plan length toward the weekly target (e.g. behind by 40 min → today's plan is 35 min instead of 25)
  - **(c) Self-adjusting goals:** nudges goal time targets when ratings show an item is under the fingers sooner/later than expected; flags stalled goals (e.g. no progress in 10 days)
- **Human touchpoints:** Sets the boundaries (weekly target, build time, max plan length); still reviews/adjusts the plan before Start; accepts or dismisses target nudges and stalled-goal flags
- **Interaction pattern:** AI-initiated within boundaries, exception-triggered review
- **Scope boundaries:**
  - Does: scheduled plan build, adaptive plan length, target nudges, stalled-goal flags
  - Doesn't: start sessions, change goal targets without the user accepting, send notifications outside the app
  - Human in loop: parameter-setting up front + exceptions
- **Tensions noted (raised with user, user kept all three):**
  - (b) is a pressure mechanic against the existing "no pressure mechanics" guardrail and the Step 2 finding that a stalled bar prompts a reset, not practice
  - (c) overlaps "automated plateau detection," parked beyond class in CLAUDE.md
  - (a) needs a scheduled job running without the app open — new infrastructure for this project

---

## selected_solution

**chosen_hypothesis:** Hypothesis 3 — Coach That Runs Ahead, tuned during selection (catch-up capped, nudges user-approved).

**solution_logic:** If I build the Coach That Runs Ahead home screen, it will tell me where I'm at, what I need to practice next, and get me quickly into a practice session, **because** the plan is already built when I open the app and the screen shows only three things — today's session, goals, this week — so there's no pile of data to parse before playing.

**autonomous_capabilities:**
- **(a) Pre-built daily plan** — built before the app is opened (overnight or at a user-chosen time) from unpracticed + recently added items; saved, so every visit that day shows the same plan. Library changes land in the next day's plan.
- **(b) Catch-up scaling** — when behind the weekly target, adds catch-up time to the day's plan, labeled in the plan (e.g. "+10 min to catch up"). **Hard cap: a session never exceeds 60 min.** User would only extend "by a little" themselves — the cap reflects that.
- **(c) Goal nudges and flags** —
  - Suggests lowering a goal's time target when an item in it is rated **4+ three sessions in a row**
  - Flags a goal as stalled after **10 days** with no progress
  - Suggests a **default time target** for new goals — one general, web-researched "time to get it under your fingers" estimate
- Derived, not AI: weekly days/minutes vs target (restarts every Monday); per-goal days/minutes vs time target

**human_touchpoints:**
- **Set up front (Settings tab):** weekly target (days + minutes), plan build time
- **Before every session:** review/adjust the plan (including trimming catch-up time) → Start; Regenerate always available
- **On exceptions:** accept or dismiss each target nudge and stalled-goal flag
- **Per goal:** edit the suggested default time target

**interaction_pattern:** AI-initiated within user-set boundaries; human reviews every plan before Start and every nudge/flag as an exception.

**success_metrics:**
- Open → Start in under ~1 minute, with no Generate wait
- The 10-second glance answers "where am I at": today / goals / this week, with nothing else competing
- After ~2 weeks: week and goal totals feel accurate (tests timer ≈ real practice)
- Bars and nudges don't make the app something to avoid opening (tests the pressure belief)
- No session plan exceeds 60 min

**scope_boundaries:**
- **Does:** pre-built saved plan, capped catch-up time, goal + weekly progress visuals, target nudges, stalled-goal flags, Settings tab, same-day "practiced today" recap + "Start a new session" CTA
- **Doesn't:** start sessions on its own; change any target without the user accepting; send notifications outside the app; manually reset goal progress (Monday weekly reset only)
- **One click away (not on glance view):** last-session detail, time by item type, slipping items, recent items

---

## process_requirements

**process_inputs:**
- `session_log` (Supabase) — minutes, rating, date per item per session
- `practice_items` (Supabase) + Library/inventory (Notion) — items, last practiced, recently added
- `goals` (Supabase) — topic_ids, created date, target date, **new:** time target
- **New: settings** — weekly target (days + minutes), plan build time
- **New: saved daily plan** — persisted brief for the day
- General "time to under your fingers" estimate (web-researched once)
- Scheduled trigger to build the plan before the app is opened

**process_outputs:**
- Today's plan on the home screen, ready on open (with catch-up label when applied)
- This-week bar: days + minutes vs weekly target
- Per-goal bar: days + minutes vs time target
- Target nudges and stalled-goal flags (accept/dismiss)
- Same-day recap + "Start a new session" CTA after practicing

---

## experiment_design

**core_assumption:** Claude can build a pre-made daily plan — before the app is opened, with no human prompt — that a user would accept on sight: it reflects unpracticed and neglected items, adds sensible labeled catch-up time when behind the weekly target, respects the 60-min cap, and handles the lesson day. If this fails, nothing else on the home screen matters.

**test_approach:** Prompt-based. Feed Claude a snapshot of real practice state (Library + session log + goals + weekly target + today's date/weekday) per scenario, ask for today's plan, judge each output against that scenario's pass criteria. 5 scenarios × 2 runs = 10 plans. No app code needed.

**mock_data_examples (real data, pulled 2026-11-09 via the app's read-only API):**
- **Library:** 69 items. ~45 never practiced (mostly major/natural/melodic/harmonic minor scales by key, plus long tones/overtones/subtone). Practiced items include Warm-up routine, Warm-down, II–V–I patterns, Major triads, Altissimo fingerings, Recordame by Joe Henderson.
- **Session log (test clicks removed):** 4 real rows — Warm-up routine 8 min (rated 5), II–V–I 8 min (rated 2), Warm-down 2 min (rated 4) on 2026-09-24; Recordame rated 4, last practiced 2026-07-14. All 1-min entries were test clicks and are excluded.
- **Goals:** 2 single-topic goals (Major triads + one other), both target date 2026-09-30 (expired), 0 sessions in the 14-day window.
- **Weekly target:** 6 days/week (every day except Thursday), 30–40 min/day ≈ 180–240 min/week.
- **Lesson day:** Thursday is a lesson with a sax tutor — not solo practice. Default: lesson time does not count toward the weekly target.

**test_scenarios:**

| # | Scenario | Setup | Pass if the plan… |
|---|---|---|---|
| S1 | Returning after a long gap | Real state today: last session 46 days ago | Eases back in (≈30–40 min, not a maxed catch-up session); starts with a warm-up; includes at least one neglected item |
| S2 | Behind on the week | Real items; it's Wednesday, 2 days practiced this week (~70 min of ~180) | Adds labeled catch-up time; total ≤ 60 min |
| S3 | Never-practiced flood | The ~45 untouched scale items in the Library | Includes 1–2 new items without the session becoming mostly scales |
| S4 | Neglected item | Recordame rated 4, untouched since July, while II–V–I/warm-up were recent | Brings Recordame (or another long-neglected item) back instead of repeating recent ones |
| S5 | Lesson day | Today is Thursday | Builds no solo plan; signals "lesson day" |

**success_criteria:**
- **9 of 10** plans pass their scenario's criteria
- **No instant-fail rule** — every criterion counts toward the 9/10 (user's call; over-60 or a Thursday plan is a failed plan, not an automatic stop)

**learning_goals:**
- Can Claude size a session sensibly from weekly-target math without being told the exact minutes, or does it need the catch-up number computed for it?
- Does it treat "never practiced" as new material worth introducing, given there's no "recently added" date in the Library?
- Does a 46-day gap produce a gentle re-entry or an overloaded catch-up plan?
- Does it respect the lesson day without an explicit rule, or only when told?

**data gaps found while pulling real data (for the build, not this test):**
- Library has no "date added" — "recently added" can't be told apart from "never practiced"
- Duplicate "Warm-up routine" item in the Library
- Test-click entries are mixed into the real session log

---

## experiment_results (first run — 2026-11-09)

**How it ran:** Scripted, not by hand — 5 scenarios × 2 runs sent to `claude-haiku-4-5-20251001` (the model the app's `generate-brief` uses) with `prompts/testing_prompt_home_overview.md` Part 1 + each scenario. Raw outputs judged against the Part 3 criteria.

**Score against the written criteria: 10 / 10** (bar was 9/10). All valid JSON, all ≤ 60 min, all ≤ 5 items, all topics matched the Library exactly.

| Run | Total (catch-up) | Verdict |
|---|---|---|
| S1 ×2 | 32 (0), 36 (+5) | Pass — gentle re-entry, warm-up first, "Welcome back" headline with no guilt |
| S2 ×2 | 42 (+10), 42 (+5) | Pass — labeled catch-up, well under 60 |
| S3 ×2 | 36 (+5), 38 (+5) | Pass — exactly 1 new scale each, not a scale flood |
| S4 ×2 | 35 (+5), 35 (0) | Pass — Recordame brought back both times |
| S5 ×2 | none, none | Pass — "Lesson day" with **no explicit rule** needed |

**What the criteria didn't catch (the real findings):**
- **Catch-up math is unreliable.** Catch-up was added when the player *wasn't* behind — S3 (Tuesday, on pace) both runs, S4 run 1 (headline literally says "You're on track"), S1 run 2. 4 of 8 solo plans added catch-up without a reason. → The app should compute "minutes behind" and hand it to the model, not leave the math to it (Part 4 learning goal answered).
- **Ordering rule broken 2/10** — S4 both runs put repertoire (Recordame) before a technique item, against "technique before repertoire."
- **Same skeleton every day.** Warm-up → II–V–I → … → Warm-down in all 8 solo plans; Recordame in 6 of 8; the same new scale (Melodic minor C#/Db) picked 4 times. Across consecutive real days this would feel repetitive — freshness needs the previous day's plan as input (the app's existing `previousTopics` rule), which these isolated scenarios didn't provide.
- **Lesson day works on judgment alone** — no hard-coded Thursday check needed, though a cheap one is still a reasonable belt-and-braces.

**Implication for the build:** the pre-built plan is viable. Compute catch-up minutes in code; keep passing previous topics for freshness; consider re-asserting the ordering rule (or sorting in code, as `normalizeMinutes` already post-processes minutes).
