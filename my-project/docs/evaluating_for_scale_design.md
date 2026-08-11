# Evaluating for Scale — Design Notes

---

## what_good_looks_like

**Primary output evaluated:** the generated session brief (`/api/generate-brief` output, rendered by `SessionTimeline`/`SessionPlayer`) — the core "session, not a list" artifact the POC's quality risk targets.

**Quality risk (revisited, not changed):** repetition — carried forward from Session 2/3 (`evaluation_design_report.md`). Session structure (sequencing/time/variation) was addressed by later build work and appears resolved, but the original repetition risk was never fixed, only deprioritized, and resurfaced independently in Session 5's scored test run.

**Did the refinement move it?** Partially, and re-verified in this step. Session 5 added a freshness guideline (prompt rule 10) and a `repeatWarning` validation check, then re-ran REP_FROZEN_04: item selection stayed identical (correct — priority still legitimately favors the same items), but the variation/why text became meaningfully different rather than reworded, and `repeatWarning` correctly fired. That result is what defines the "Acceptable" level below — the system has moved off its original "Failing" score, but hasn't reached "Excellent."

**Three plain levels:**
- **Excellent** — sequenced, time-boxed, stays in the 30–40 min target, and when ratings are frozen the *approach* visibly changes day to day (not just reworded).
- **Acceptable** — priority/sequencing/time budget all correct, but freshness is superficial — same items, same order, same minutes, only the wording of the why/variation text differs. This is where the system sits today, post-refinement.
- **Failing** — identical item list, identical order, identical minutes, and no meaningful variation in approach either.

**Anchor examples (reused from existing test runs):**
- **Good** — REP_FLOOD_05 (`agent_behavior_design.md` scored_test_run), scored 4/5: correctly limited to 4 of 5 neglected items, prioritized lowest-rated + longest-neglected, stayed within the 30–40 min budget.
- **Bad** — REP_FROZEN_04's original run (`agent_behavior_design.md` scored_test_run), scored 2/5: two identical runs of `buildBriefPrompt` produced the exact same 4 items, same order, same minutes — no mechanism existed to vary it without new external data.

**Known residual gap (checked this session, not scored against the primary bar):** re-traced FB_PARTIAL_03 against the real app. The original scenario (user unchecks some practiced items in a feedback form) is no longer reachable — the real `SessionFeedback` flow only ever renders with `actualMinutes` pre-filled, no checkboxes, so items can't be selectively omitted post-practice. A narrower version of the same underlying risk survives: `SessionPlayer.requestExit()` only shows the exit-confirmation guardrail when `actuals.current` is non-empty (i.e., at least one item was marked "Done"). If a user exits while the *current* item is still in progress — first item, or mid-item with no "Done" clicked yet — the confirmation is skipped and progress is silently discarded, the exact failure mode the guardrail was built to prevent, just on the one item it doesn't track. There is also no `beforeunload` handler, so closing the tab/navigating away bypasses `requestExit()` entirely regardless of progress. Logged here as a known, unmitigated residual — not elevated to a primary risk.

---

## ai_judge_check

**Rubric handed to the judge:** the three-level bar from Step 1 (Excellent / Acceptable / Failing, defined above) plus the two anchor examples.

**Outputs judged:**

| Output | Judge verdict | Own (Session 5 / this session) score | Agreement |
|---|---|---|---|
| REP_FLOOD_05 (existing) | Excellent | 4/5 (Session 5) | Match — but circular: this output *is* the "Good" anchor the rubric was built from |
| REP_FROZEN_04, original run (existing) | Failing | 2/5 (Session 5) | Match — also circular: this output *is* the "Bad" anchor |
| REP_FROZEN_04, post-refinement retest (existing) | Acceptable | Not previously given a numeric score — described qualitatively in `agent_behavior_design.md` addendum | New signal, not circular: judge's read is consistent with the documented description (items/order/minutes unchanged, why-text meaningfully varied) |
| REP_DOMINANT_03 (fresh, live-generated this session — 1 item at 1/5, 4 items at 4/5) | Rubric didn't apply cleanly — judged instead against the test case's own original success criteria (`evaluation_design_report.md`): pass, 3 of 4 items non-weak, budget and sequencing held | Not previously run | New signal: surfaced that the Step 1 rubric is scoped to repeat-day freshness only and has no vocabulary for a single-run fixation case |

**Calibration finding:** two of the four judged outputs were the literal anchor examples the rubric was defined from, so agreement there is guaranteed, not evidence of a trustworthy judge. The two real signals — the retest and the fresh REP_DOMINANT_03 run — both held up without contradicting existing judgment.

**Scope question raised and resolved:** the rubric can't score anything outside "same set/order/minutes across repeated days" (confirmed live: REP_DOMINANT_03, a single-run fixation case, fell outside it entirely). Decision: not a real gap for this project — the practice items in question genuinely take multiple days to improve, so the domain's real risk is repeat-day repetition, which is exactly what the rubric covers. No rubric expansion needed for now.

**Takeaway — where to trust it, where to keep a human:** trustworthy for exactly the scenario it was built for (repeat-day freshness on the session brief). Keep a human eye on anything describing a failure mode outside that shape — the rubric has no vocabulary for it yet, and a fixation-style case proved that live rather than hypothetically.

---

## scaling_reflection

**Where quality slips first at 100×:** not the freshness risk the current rubric covers — that's about re-shuffling a fixed pool the user themselves stocked. The real gap is **curriculum/pacing blindness**: the system has no notion of a progression arc, so it can't tell when a learner has outgrown their current material and is ready for the next thing. At 1 user (today), that gap is invisible because the user hand-feeds their own inventory and self-corrects via chat. At 100×, every learner would sit on the same static, reactive rating/gap/times-practiced logic regardless of where they actually are in their development — this is the "skill-level blindness" and "context-awareness" risk already named in `evaluation_design_report.md`'s quality dimensions, but never built for or tested, since Session 2/3's test matrix was scoped to repetition only.

**How they'd know (signals, not built yet):**
- A sustained mastery-level rating on an item across multiple sessions in a row (not just one good day)
- An explicit self-report via the existing chat tools ("this feels too easy")
- Explicitly rejected: a fixed time-in-module trigger — not an honest signal on its own

**What gets expensive or slow:** genuinely unknown at this point — no real multi-user usage to reason from yet, so no lever (cheaper model, caching, batching) has been chosen. Deferred honestly rather than guessed at.

**What would you watch vs. defer:**
- **Watch now:** nothing needs building at single-user scale — but the two mastery signals above are worth staying self-aware of, since right now the user manually plays the role the module system would eventually automate.
- **Defer (real, beyond class):** a **linear** skill/knowledge module system — modules arranged in a fixed learning sequence, advanced by the two confirmed signals (not time-based), with spaced review pulled back in from earlier modules so mastered material doesn't disappear once superseded. Also deferred: cost/speed optimization, once there's real usage data to act on.

**Connection back to original eval work:** this is a genuinely new failure mode that Session 2/3's criteria never named — they were scoped to repetition, not progression — carried forward here as a flagged, not-yet-evaluated risk rather than folded into the existing rubric.
