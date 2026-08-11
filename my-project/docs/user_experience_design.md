# User Experience Design — Jazz Saxophone Daily Coach

---

## user_needs

**what_user_provides:**
- Chat messages — building/updating long-term inventory (`add_practice_topic`/`update_practice_topic`, applies immediately to Notion) or nudging today's plan (`propose_plan_change`, needs accept)
- Post-session ratings (1–5) and optional notes per practiced item
- Occasional sheet-music reference image uploads
- New: **goals** — no name. A goal is just one or more existing inventory topics plus an optional finish date. From an inventory row: click "+ Add goal" → pick a date → Confirm/Cancel, nothing else asked

**what_user_sees:**
- The generated session brief — sequenced, timed, with variations and one YouTube link for the weakest item
- A repeat-warning banner when today's plan matches last session's item set exactly
- Live timer, metronome, and notation (or uploaded excerpt) during practice
- Streak panel, "today's recap," and the read-only inventory table
- New: per goal, **frequency and rating shown as two separate indicators**, not a single blended score — plus the finish date if one is set. Goal cards on the Session tab and Inventory tab label each goal by its topic list (e.g. "Major scales, ii-V-I arpeggios"), never a typed name

**what_user_controls:**
- Adjust minutes or remove items from the brief before starting; regenerate entirely
- Mid-session edits via chat (propose → accept/reject)
- Exit mid-session with a real choice: log completed items, discard entirely, or keep practicing
- New: create a single-topic goal from any inventory row (date only); remove a topic from a goal via its badge; push a goal's finish date later at any time (no pressure lock-in). Grouping multiple topics into one goal is no longer a row-level UI action — it's reachable via the `set_goal` chat tool

**what_user_approves:**
- The session brief, before practicing
- Any chat-proposed plan change (never auto-applies)
- Final ratings/notes before submit writes to Notion + Supabase
- The exit-with-partial-progress choice

**user_assumptions:**
- The goal's rating component reuses existing per-topic rating data — no new rating scale
- "Frequency" for a goal means practice frequency across its topic group specifically, not a separate check-in mechanism
- **Surfaced during this workflow, not assumed going in:** the user was implicitly trusting that the YouTube video and generated notation for a flagged item actually match that item's specific topic (e.g. a scale's exact quality). That assumption doesn't hold today — see `ai_ux_risks` below.

---

## bugs_found_and_fixed_during_this_workflow

**Notation mismatch (fixed):** `parseTechniqueItem` in `src/lib/notation.ts` had no case for "melodic minor" or "harmonic minor" — both fell through to the generic `/minor/` check and were silently rendered as natural minor, a different scale (melodic minor raises the 6th/7th ascending; harmonic minor raises only the 7th). Fixed by adding explicit `melodicMinor` and `harmonicMinor` quality branches (checked before the generic minor fallback), their correct degree patterns, and labels.

**YouTube video mismatch (not a bug — see AI risk below):** confirmed with the user this is the video itself being topically irrelevant (e.g. brief says "F# melodic minor," video shown is about an unrelated scale/exercise), not a wiring issue where the wrong item's video gets shown. This is inherent to "search YouTube, take the top result" and is the "Video drift" risk already named in `evaluation_design_report.md` (impact 2) — addressed under Step 3.

---

## ownership_rules

| Piece | Owner | Rule |
|---|---|---|
| Long-term inventory (Notion) | Co-authored | User builds it via chat; `add_practice_topic`/`update_practice_topic` apply immediately — system tracks state (rating, gap, times practiced), user can correct via chat at any time |
| Today's session brief | System proposes, user approves/edits | System drafts it; user can adjust minutes, remove items, or regenerate before approving |
| Mid-session plan edits | System proposes, user approves/edits | Same propose → accept/reject pattern as pre-session, via `propose_plan_change` — never auto-applies |
| Post-session ratings/notes | User-owned | System pre-fills minutes from the timer as a starting point; ratings and notes are the user's own signal, not overridden |
| Goals (topic set, finish date — no name) | User-owned | User creates (date-only, from a row), removes topics via badge, and moves the finish date at will; system never sets or auto-adjusts a goal |
| Goal progress (frequency + rating) | Agent-owned | Computed entirely from existing tracked data; user cannot manually override the displayed numbers — if they're wrong, the fix is to practice or re-rate, not edit the score directly |
| Streak/recap/inventory views | Agent-owned | Read-only displays of tracked state |

---

## ai_ux_risks

| Risk | Where it occurs | User oversight mechanism |
|---|---|---|
| 🔍 Hallucination / irrelevant content | YouTube link fetched by searching `"${topic} jazz saxophone"` and taking the top result — confirmed today to sometimes surface a video about a different scale/exercise than the one flagged | **Gap — no mechanism today.** The video renders with no indication it might not match. Needs a fix (below), not just documentation. |
| 🎲 Stochastic behavior | Plan generation (Haiku) — same underlying state could still produce a differently-selected item set on regeneration | Already covered: "Regenerate" button lets the user reroll if a brief feels off; `repeatWarning` flags the opposite failure (too consistent) |
| 🔄 Context loss | Mid-session chat — coach references the current plan/log each turn, not a persistent memory across sessions | Not a practical risk here — each chat is scoped to one session's context by design, nothing expected to persist |
| 🎯 Instruction-following failures | Chat-driven plan edits — coach could misread which topic the user means | Already covered: `propose_plan_change` always shows an accept/reject card naming the exact target/new topic and reason before anything changes |
| 📊 Overconfidence | Goal progress score, and the YouTube video itself (presented as *the* relevant video, not *a* candidate) | Goal score: mitigated by design — frequency and rating shown as two separate numbers, not one confident blend, so the user can see *why* a score is low. YouTube: **gap**, see below. |

**Structural fix needed — YouTube relevance (not just a UI cue):** this ties to the primary risk pattern above (overconfidence + hallucination-adjacent) and needs more than a label. Two changes, both applied to `src/`:
1. **Guardrail in `generate-brief/route.ts`:** tighten `fetchYouTubeLink`'s query to include the parsed scale/arpeggio quality explicitly (not just the raw topic string) where `parseTechniqueItem` can parse it, giving YouTube's search a more specific signal instead of a freeform topic name.
2. **Visible cue in `SessionPlayer.tsx`:** label the embedded video "Suggested — verify it matches [exact topic]" rather than presenting it as a confirmed match, so the user's own judgment is the actual check, not an implied guarantee.

**Applied in Step 4:** both changes built — `generate-brief/route.ts` searches on the parsed canonical scale name; `SessionPlayer.tsx` shows the "Suggested — verify" cue. Logged in `docs/agent_behavior_design.md` under the 2026-08-03 addendum. This reduces the risk but doesn't eliminate it — YouTube search relevance is fundamentally probabilistic.

---

## interaction_flow

See the flow confirmed with the user during Step 4 planning:

1. **Start** — Session tab, generate or view today's recap; goal progress visible on the home screen and manageable from the Inventory tab (revised post-launch — see note below), independent of the daily loop
2. **While it works** — brief-generation loading state; repeat-warning banner if the plan matches last session's set exactly
3. **Checkpoints** — approve/adjust/regenerate the brief; accept/reject any chat-proposed edit; exit-mid-session choice (log partial / discard / keep going); explicit submit on post-session ratings
4. **When something's off** — regenerate a bad brief; reject a misread proposal; the YouTube video now carries a verify cue instead of implying a guaranteed match
5. **Done** — write-back to Notion + Supabase, streak/recap update, return loop is tomorrow's fresh brief; goals update passively as sessions log

## ui_visibility

**Ownership/AI-risk cues added:**
- Repeat-warning banner (`PracticeApp.tsx`) — surfaces the freshness-guideline failure case
- Exit-confirmation panel (`SessionPlayer.tsx`) — makes the discard-vs-log choice explicit instead of implicit
- "Suggested — verify it matches [topic]" cue on the embedded YouTube video (`SessionPlayer.tsx`)
- Goal cards show frequency and rating as two separate numbers, never a single blended score (`InventoryTable.tsx`, `GoalsSummary.tsx`)

**Design pass and consistency changes made:**
- Typography ramp added to `globals.css` (`@layer base`: h1/h2/h3/p/small)
- Goal management (originally its own tab, `GoalsPanel.tsx`) and home-screen goal summary widget (`GoalsSummary.tsx`) built using only existing shadcn components (`Card`, `Button`, `Badge`) plus hand-styled form inputs matching the existing input/textarea convention (`border-input`, `bg-background`, focus-visible ring) — no new component library introduced

**Revised after first browser test:** a standalone "Goals" tab felt like a separate workflow disconnected from the inventory it draws from. Merged goal management directly into the Inventory tab instead — goal progress cards render above the table, and each row originally got an inline "+ Add to goal…" select (assign to an existing goal or create a new one). `GoalsPanel.tsx` was deleted; `InventoryTable.tsx` now owns this. The data model and aggregation logic (`lib/goals.ts`, `/api/goals`, the home-screen `GoalsSummary` widget, the `set_goal` chat tool) were unaffected — only the entry point moved.
- `UI Conventions` section added to `CLAUDE.md` (theme, typography, components, layout)
- Visual-reference design pass (Figma frame / sketch / screenshot) was not used this round — existing component/layout patterns were extended directly since they already covered the new goals surfaces well

**Revised again after further testing — goal name dropped, row flow simplified:**
- Removed the `title` field entirely — a goal is identified only by its topic set. Every place that displayed a name now derives a label by joining topic names (`goalLabel()` in `InventoryTable.tsx`, `GoalsSummary.tsx`, `SessionGoals.tsx`)
- The per-row "+ Add to goal…" select (existing goal or new) was replaced with a single "+ Add goal" button → a date picker → Confirm/Cancel, exactly matching the user's request for "only a date, nothing else." Joining a topic into an already-existing multi-topic goal is no longer a row-level action — `set_goal` via chat is now the only way to group multiple topics into one goal
- The live `goals` table still has a `not null` title column (the drop-column migration was never run — no working DB/CLI access in this environment). Rather than keep blocking on that, `createGoal` now inserts an empty-string placeholder for it. The app never reads or exposes `title` anywhere; the column is inert leftover schema, safe to drop later, not a dependency for anything to work today

**New chat capability:** `set_goal` tool added to `/api/chat/route.ts` — creates or updates a goal via chat by matching topic names against the existing inventory (same existing-topic-only constraint as `propose_plan_change`), applies immediately like the other inventory-mutating tools. It matches an existing goal by exact topic-set equality (not by name, since there isn't one) and updates its finish date if found, otherwise creates a new goal.

**Also added — goals visibility on the Session tab (`SessionGoals.tsx`):** a read-only "Ongoing Goals" card now sits above the session brief, showing each goal's derived label, frequency, rating, and finish date. Editing stays in Inventory, where the topics live; this is purely for landing-page orientation before practicing.
