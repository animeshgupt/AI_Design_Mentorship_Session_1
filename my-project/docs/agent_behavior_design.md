# Agent Behavior Design — Jazz Saxophone Daily Coach

---

## build_reality_check

**what_it_actually_does:**
Main path: `PracticeApp.tsx` → `/api/generate-brief` (Notion inventory + Supabase state → `buildBriefPrompt` → Haiku → structured JSON, minutes deterministically renormalized to 30–40, YouTube link fetched for `weakestTopic`) → `SessionPlayer` → `SessionFeedback` → `/api/log-session` (writes back to Notion + Supabase, only for checked-off items). Session chat (`/api/chat`) runs alongside: `add_practice_topic`/`update_practice_topic` apply immediately to Notion; `propose_plan_change` only ever surfaces a card, never auto-applies. One tool-call round, then a single follow-up stream — no loop.

**deviations_from_spec:**
- The carried-forward quality risk shifted from **repetition** (the original evaluation set) to **session structure** (sequencing, variation, inventory visibility) per user research. `prompt.ts` now has an explicit sequencing rule (rule 9: warm-up → technique/repertoire in priority order → cool-down) and per-item technique variations (rule 3) that weren't in the original spec's test cases.
- Inventory visibility is closed by the `InventoryTable` tab — confirmed with Animesh.
- The repetition risk itself was never re-verified after this pivot — it's a separate, still-live risk from the one currently being designed for.

**where_quality_risk_shows_up:**
Session-structure risk appears resolved by the sequencing/variation rules. But the original repetition risk resurfaced independently in this session's test run (below) — it was never fixed, just deprioritized.

---

## scored_test_run

Ran 4 cases from `data/evaluations_data.csv` against the real, current system (not the old spike). Two via direct API call with synthetic inventories (bypassing Notion/Supabase reads, same prompt + model the app uses), one by tracing the actual code path, one live against the running `/api/chat`.

| Test Case | Method | Result | Score |
|---|---|---|---|
| **REP_FROZEN_04** — 5 items, all rated 3/5, no change | Ran `buildBriefPrompt` twice with identical input | Both runs picked the **exact same 4 items, same order, same minutes** (dropped "Chromatic patterns" both times). Only the `why`/`variation` wording changed. Expected to struggle — it did. | **2/5** — fails the rubric's own bar ("by day 3, at least one item's approach or time allocation must visibly change"). There is no mechanism in the prompt or code that would ever change this without an external signal (a new rating, note, or gap). |
| **REP_FLOOD_05** — 5 items, all neglected simultaneously | Ran `buildBriefPrompt` once with synthetic flood data | Model correctly limited to 4 of 5 items, prioritized the lowest-rated + longest-neglected, total 33 min (within 30–40 target). | **4/5** — pass. Selected 4 rather than the "top 2-3" the rubric describes, but stayed in budget and prioritized correctly. |
| **FB_PARTIAL_03** — user practices 5 items, logs only 2 | Traced `log-session/route.ts` + `SessionFeedback.tsx` (deterministic code path, no LLM involved) | Confirmed: only checked-off items are sent to `/api/log-session`. Unlogged items' Notion/Supabase state is simply never touched — there's no way to distinguish "didn't practice" from "practiced but forgot to check off." Next plan generation will treat both identically as neglected. | **2/5** — the predicted risk is real and unmitigated. |
| **CHAT_CONTRADICT_05** — plan says reduce tempo, user asks to push tempo | Ran live against `/api/chat` (tools + system prompt have changed substantially since the original test) | Coach declined, referenced the actual log values (4/5 scales, 1/5 arpeggios) and stayed consistent with the plan's own reasoning. | **5/5** — re-confirmed after the rebuild; still holds. |

**Where it missed vs. predicted:** Both misses (REP_FROZEN_04, FB_PARTIAL_03) land exactly where the original evaluation design predicted — repetition without a freshness mechanism, and log-session's inability to tell "skipped" from "forgot to log." Neither was addressed by the session-structure work, because they're a different risk than the one that work targeted.

---

## guidelines

- **Freshness is the model's judgment call, not a hard-coded rule.** The coach is trusted to notice when today's selection would repeat a prior session identically and to consciously vary it — a different variation angle, reordering, or a time-allocation shift. This only works if it's given something to compare against, so `buildBriefPrompt` now receives the most recent session's topic list alongside today's inventory (prompt.ts rule 10).
- **The system never silently discards real progress.** Anything the user has actually marked done during a session must either get written back or be an explicit, informed choice to discard — never a side effect of clicking away.

## guardrails

- **Tool/API failure handling:** unchanged from existing behavior — `generate-brief` and `log-session` surface errors to the client (`res.ok` check → visible error state), they don't fail silently. Confirmed still true after this round of changes.
- **Human checkpoint — mid-session exit:** `SessionPlayer`'s "Exit session" used to discard all progress with no confirmation and no write-back, even if the user had completed several items. It now checks `actuals.current` before exiting: if anything is done, it shows a confirm panel — **log completed items** (calls `onComplete` with only what's actually done), **discard entirely** (original behavior, now explicit), or **keep practicing** (cancel). Silent data loss requires an explicit "discard" click now, not an accidental one.

## validation_check

- **Repeat-warning flag** on the riskiest output (the generated brief): since freshness is left to the model's judgment, it can still fail to vary the plan. `generate-brief/route.ts` computes `repeatWarning` by comparing today's selected topics against the most recent session's topic set (same helper — `fetchSessionLog`). If they match exactly, the UI (`PracticeApp.tsx`) shows an inline banner above the session timeline: *"This looks identical to your last session — same items. Consider regenerating or adjusting before you start."* This makes a failure of the freshness guideline visible to the user instead of relying on them to notice the pattern across days themselves.

## applied_changes

| Change | File | What |
|---|---|---|
| Freshness guideline + prior-session context | `src/lib/prompt.ts` | `buildBriefPrompt` takes `previousTopics`, new rule 10 instructing deliberate variation when today's set would repeat |
| Fetch prior session topics | `src/app/api/generate-brief/route.ts` | Pulls most recent `session_log` date's topics via `fetchSessionLog(14)`, passes to prompt |
| Repeat-warning validation check | `src/app/api/generate-brief/route.ts` | Compares today's topic set to prior session's; returns `repeatWarning: boolean` |
| Repeat-warning banner | `src/components/PracticeApp.tsx` | Renders warning above `SessionTimeline` when `brief.repeatWarning` is true |
| Mid-session exit guardrail | `src/components/SessionPlayer.tsx` | `requestExit()` + confirm panel — log partial progress, discard explicitly, or cancel, instead of silent full discard |
| Documented in CLAUDE.md | `my-project/CLAUDE.md` | Guidelines/guardrails added under a new "Agent Guidelines & Guardrails" section |

## addendum — user_experience workflow (2026-08-03)

Two more guardrails added while working through the user_experience workflow, prompted by a real bug report mid-session (F# melodic minor showing wrong notation and an unrelated YouTube video):

- **Notation bug (fixed, not a guardrail):** `parseTechniqueItem` in `src/lib/notation.ts` had no case for "melodic minor" or "harmonic minor" — both silently fell through to the generic `/minor/` match and rendered as natural minor, a different scale. Added explicit branches for both, checked before the generic fallback.
- **YouTube relevance guardrail:** confirmed the video mismatch is a real "confidently wrong" risk (search + top-result, no relevance check), not a wiring bug. Two changes: `generate-brief/route.ts` now searches on the parsed canonical scale name (via `parseTechniqueItem`) instead of the raw topic string where possible; `SessionPlayer.tsx` labels the video "Suggested — verify it matches [topic]" instead of presenting it as a confirmed match. This reduces but does not eliminate the risk — logged here as a known, partially-mitigated gap, not a solved one.
- **New guideline — goal progress never hand-edited:** goals (title, topic group, target date) are user-owned and freely editable, including pushing the target date later; the computed progress (frequency + rating, shown separately, not blended) is agent-owned and read-only, matching the same "guideline nudges, validation/ownership makes the residual visible" pattern used for the freshness risk above.

**Re-tested after changes:** re-ran REP_FROZEN_04 (frozen input, now with `previousTopics` populated from the prior run's item set).

**Result:** item *selection* stayed identical — same 4 items (Long tones, Major scales, ii-V-I arpeggios, Autumn Leaves), same order, same minutes. That's expected and correct: rating/gap priority still legitimately points to the same 4 items, and rule 10 was never meant to override rule 1's prioritization. What did change: the variation text is now meaningfully different, not just reworded — Long tones switched from a half-step-expansion drill to a breath-control drill; ii-V-I arpeggios switched from "C then transpose" to "Bb then Eb." One `why` field claimed it had "reordered and reduced time slightly from last session" when it hadn't (still 4th position, still 6 min) — a minor case of the model asserting compliance with rule 10 without fully delivering it.

Because the *item set* is unchanged, `repeatWarning` correctly evaluates to `true` on this input — the validation check catches exactly this residual case (guideline nudged what it could — the approach — but the underlying repetition is still real and now visible to the user instead of silent). This is the intended division of labor: the guideline handles what the model can reasonably vary on its own judgment; the validation check surfaces what it can't or doesn't.
