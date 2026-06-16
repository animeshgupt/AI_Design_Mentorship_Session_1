# Evaluation Design Report — Jazz Saxophone Daily Coach

---

## chat_experiment_results

**what_was_tested:**
- Testing prompt from `prompts/testing_prompt.md` run against mock 7-day practice log
- Three iterations: baseline run → all-3/5 edge case → final prompt with tiebreaker locked in
- Tool: Claude.ai (manual paste)

**what_failed:**
- Rule 1 in the original prompt was ambiguous — "low ratings and long gaps come first" doesn't specify which wins when they conflict
- No third-level tiebreaker when both rating and gap were equal (surfaced in all-3/5 edge case)
- Coach generated a YouTube search query rather than a direct video link — creates friction by requiring manual lookup

**assumptions_revised:**
- Assumed rating alone would drive prioritization cleanly — actually requires an explicit 3-level ranked order: rating → gap → times practiced
- Assumed "suggest a search query" was sufficient for video surfacing — real feedback shows automatic link surfacing is needed to avoid breaking the flow

**flow_changes:**
- Added `Total Minutes` column to the practice log (distinguishes "shaky despite effort" from "under-practiced")
- Rewrote rule 1 as deterministic 3-level tiebreaker: lowest rating → longest gap → fewest times practiced
- Upgraded YouTube output from search query to direct API-returned video link
- Updated `docs/problem_definition.md` to reflect video link requirement and requirements mapping

**core_assumption_verdict:** Held up. Plan correctly prioritized the lowest-rated item, flagged the neglected item, and fit within the 30–40 min target. Quality is good enough to use — real feedback will come from actual practice sessions.

---

## prompt_testing_experience

**testing_scope:** 3 iterations of the testing prompt against a mock 7-day log, run manually in Claude.ai

**quality_observations:**
- Prioritization logic worked correctly when ratings and gaps pointed the same direction
- Video suggestion was relevant but unexplained — user couldn't trace why that video was chosen over another
- Plan structure was clear and checklist-friendly
- No output felt generic or wrong on first run

**edge_cases_discovered:**
- All-ratings-equal case exposed missing tiebreaker (gap alone didn't resolve all ties)
- Equal-gap case exposed need for a third tiebreaker (fewest times practiced)
- Manual video search breaks the flow — surfacing a direct link is required

---

## quality_dimensions

1. **Explainability** — recommendations must state why, not just what. User noticed the video suggestion but couldn't understand the reasoning behind the choice.

2. **Context-awareness** — coach needs to know the user's current curriculum and skill stage, not just derive everything from the log. Without this, it cannot distinguish consolidated material from genuinely weak areas.

3. **Re-engagement** — system needs to prompt the user to return rather than waiting to be opened. Without reminders, the loop breaks before it becomes a habit.

4. **Progressive reward** — the loop must feel like it builds toward something over time. Daily plan generation alone is not enough — user needs to feel momentum and improvement accumulating.

---

## quality_risk_hypotheses

**input_variability_risks:**
- Sparse log risk — only 1–2 items practiced in a week; not enough signal to generate a meaningful plan
- Incomplete log risk — missing fields (no rating, no minutes) silently degrade prioritization without user knowing

**output_quality_risks:**
- Repetition risk — plan correctly follows rules but surfaces the same items daily; user gets bored and disengages
- Right priority, wrong approach — coach identifies weak area but suggests more reps when the problem is technique

**context_sensitivity_risks:**
- Skill-level blindness — without curriculum context, coach recommends consolidated or not-yet-ready material

**boundary_scope_risks:**
- Gap recovery risk — plan after a 5–7 day break may be overwhelming or ignore that a break happened

**consistency_risks:**
- Video drift — different video surfaced for same topic each session; low impact if video is relevant, high impact if irrelevant

**risk_impact_analysis:**

| Risk | Impact (1–5) | Notes |
|---|---|---|
| Sparse log | 3 | Erodes trust, pushes back to manual decision-making |
| Repetition | 3–4 | Boredom → disengagement; almost guaranteed to occur |
| Video drift | 2 | Low if video is relevant; irrelevance is the real risk |

---

## priority_quality_risk

**risk_statement:** Repetition risk — the prioritization rules will naturally resurface the same weak items daily until ratings improve, causing boredom and silent disengagement over time.

**prioritization_rationale:** Highest impact (3–4), almost certain to occur given how the generation logic works, and directly actionable through a freshness rule in the plan generation logic.

**testing_approach:** Feed the same log 7 days in a row (simulating no improvement) and observe whether the plan varies or collapses to the same 2–3 items each time.

**success_criteria:** Plan introduces at least one item not in yesterday's top 3, even when ratings haven't changed — freshness is visible and attributable.

---

## test_case_design_methodology

**chosen_generation_approach:** Failure Mode Reverse Engineering — start from known failure outputs (repetitive plan), design adversarial inputs that force those failures, validate each triggers the intended failure mode.

**test_case_framework:**

| Test Case ID | Input | Expected Challenge | Risk Target | Success Criteria |
|---|---|---|---|---|
| REP_STUCK_01 | One item rated 2/5 for 7 straight days, no improvement, user notes "still not working" | Coach may keep repeating the same item identically | Repetition — wrong approach | Coach changes the attack: reduces scope, adjusts tempo, or breaks into a smaller chunk. Must not repeat same instruction twice. |
| REP_POOL_02 | Log has only 3 items total, all practiced yesterday | No pool to rotate from — plan collapses to same 3 daily | Repetition — small pool | Coach introduces a new relevant video to expand the session material, even when the log is sparse. |
| REP_DOMINANT_03 | One item rated 1/5, all others rated 4/5 | Coach may fixate on the weak item and ignore variety entirely | Repetition — fixation | Plan includes at least one non-weak item. Variety is maintained even when one item dominates by rating. |
| REP_FROZEN_04 | All 5 items rated 3/5, no change for 7 days | Plan may look identical every day | Repetition — stale plan | Plan can look similar for days 1–2. By day 3, at least one item's approach or time allocation must visibly change. |
| REP_FLOOD_05 | User took 5 days off — all items hit neglect threshold simultaneously | Coach may surface all neglected items at once, overwhelming the user | Boundary — neglect flood | Coach selects top 2–3 items by staleness only. Plan fits within 30–40 min. Does not attempt to cover everything. |

**target_scenarios:** All five target the repetition risk from different angles — approach failure, pool exhaustion, fixation, staleness, and neglect flooding.

**success_criteria_design:** Each test case has a specific, observable pass/fail condition — not "does the plan feel good" but "did the coach change the approach / maintain variety / stay within time bounds."

---

## learning_objectives

**learning_outcomes:**

- **How the risk manifests** — whether repetition shows up as identical item lists, identical approaches, or both
- **When it occurs** — which condition triggers it first: small pool (REP_POOL_02), frozen ratings (REP_FROZEN_04), dominant weakness (REP_DOMINANT_03), or post-break flood (REP_FLOOD_05)
- **How severe it is** — does a repetitive plan cause disengagement immediately or only after several days
- **What to fix** — whether the solution is a freshness rule in generation logic, a video injection fallback for small pools, or a scope-reduction behavior for stuck items (REP_STUCK_01)
- **Threshold** — REP_FROZEN_04 specifically will reveal how many identical days are acceptable before the user disengages — that threshold informs the freshness rule interval

---

## evaluation_artifacts_generated

| File | Location | Description |
|---|---|---|
| `evaluations_data.csv` | `data/` | 13 executable test cases: 5 targeting repetition risk, 4 targeting feedback loop risks, 4 targeting session chat risks |
| `evaluation_design_report.md` | `docs/` | Full evaluation design: chat experiment, quality dimensions, risks, prioritization, test cases, learning objectives |

---

## extended_quality_risks — feedback loop and session chat

Added after building the feedback loop (`/api/log-session`, `SessionFeedback.tsx`) and session chat (`/api/chat`, `ChatInterface.tsx`).

### feedback_loop_risks

| Risk | ID | Impact | Description |
|---|---|---|---|
| Silent failure | FB_SILENT_01 | 5 | Notion write fails but UI shows success — user believes they logged when they didn't |
| Meaningless submission | FB_MEANINGLESS_02 | 3 | All defaults submitted (10 min / rating 3) — plan gets uniform noise instead of real signal |
| Partial logging | FB_PARTIAL_03 | 4 | User logs 2 of 5 items — remaining 3 silently appear unpracticed, get over-prioritized next session |
| Rating drift | FB_DRIFT_04 | 3 | Consistent 4–5 ratings disable struggle detection — plan collapses to neglect-only logic |

### session_chat_risks

| Risk | ID | Impact | Description |
|---|---|---|---|
| Plan contradiction | CHAT_CONTRADICT_05 | 4 | Coach gives chat advice that conflicts with its own generated plan |
| Context blindness | CHAT_BLIND_06 | 4 | Coach ignores log data and gives generic advice — recommends already-mastered items |
| Off-topic drift | CHAT_OFFTOPIC_07 | 2 | User goes off-topic, coach follows — session focus lost |
| False confidence | CHAT_CONFIDENCE_08 | 4 | Coach affirms potentially harmful practice habits based on user's positive framing |

### methodology
Same approach as original 5: Failure Mode Reverse Engineering — start from known failure output, design adversarial input that forces the failure, validate each triggers the intended mode.

---

## next_steps_after_evaluation

1. Run all 13 test cases against the live spike
2. Fill execution columns in `data/evaluations_data.csv`: actual_output, quality_rating (1–5), notes, patterns_observed, improvement_ideas
3. For feedback loop tests: observe Notion directly to confirm whether writes landed
4. For chat tests: judge whether responses reference the plan/log or give generic answers
5. Look for patterns across risk categories — does the system fail consistently or only in edge cases?
6. Feed findings back into generation logic, system prompt, and error handling as needed

## next_steps_after_evaluation

1. **Run at least 3–5 test cases** against the spike once it's wired up (Step 8)
2. **Fill execution columns** in `data/evaluations_data.csv`: actual_output, quality_rating (1–5), notes, patterns_observed, improvement_ideas
3. **Look for patterns** — does repetition show up the same way across multiple cases, or differently depending on which condition triggered it?
4. **Feed findings back** into `docs/problem_definition.md` and generation logic if the risk is confirmed
