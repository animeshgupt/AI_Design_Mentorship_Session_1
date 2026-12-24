# Blue Bridge: Jazz Saxophone Practice Coach

---

## What This Project Is

A personal practice coaching system for jazz saxophone learning. It generates daily practice plans based on logged sessions, tracks what's being avoided or neglected, and surfaces relevant YouTube videos and exercises — so Animesh stops defaulting to comfortable material and makes intentional progress.

## My Context

Animesh is a Product Designer at Dell with 8 years of UX experience and a solid front-end development background (TypeScript, JavaScript, Python, HTML/CSS). He thinks in systems and human-centered design. This course is his structured entry into building with AI — he's here to learn by doing, not just reading about it.

## Project Phase

Past the initial POC — session brief, goals feature, UI overhaul, and agent guardrails are all built and verified. See `docs/session_log.md` for current build status and next steps.

## Key Files to Read

- `docs/participant_profile.md` — who Animesh is and how he likes to work
- `docs/problem_definition.md` — the problem, assumptions, solution hypotheses, selected solution, and experiment design
- `docs/decisions.md` — choices made and reasoning behind them
- `docs/session_log.md` — what happened in recent sessions
- `docs/evaluation_design_report.md` — quality risks, test case methodology, 13 test cases across plan generation, feedback loop, and chat
- `docs/user_research_findings.md` — self-interview synthesis, confirmed quality risk, and build implications
- `docs/implementation_design.md` — interaction model, data flow, POC scope, what's cut/parked
- `docs/agent_behavior_design.md` — agent guideline/guardrail scoring and method
- `docs/user_experience_design.md` — four-lens user needs, ownership rules, interaction flow
- `docs/specs/poc_specs.md` — build specs for the first POC version
- `data/evaluations_data.csv` — 13 executable test cases (5 repetition risk, 4 feedback loop, 4 session chat)

## Working Preferences

- **Guide with questions, don't prescribe answers** — Animesh thinks best when pushed to figure things out himself
- **Ask one question at a time** — don't overwhelm with a list
- **When he's stuck**, ask what he's already tried or what he thinks the issue is before offering a solution
- **Direct answers only when explicitly asked** — otherwise Socratic mode
- **Keep responses concise, plain language, one clear point at a time** — he reads fast, no jargon without explanation
- Use UX or design analogies when explaining technical concepts
- Treat him as a capable builder who needs thinking partners, not instructions

## What Claude Should Always Do

- Ask before making large structural changes to files or folders
- APPEND new dated entries to `docs/decisions.md` — never edit or remove past entries
- APPEND new entries to `docs/session_log.md` at the end of each session
- Build the simplest testable version first, then evolve toward the ambitious one — prefer the most straightforward approach that solves the actual problem
- Explain what you're doing before writing code for complex tasks
- Challenge assumptions about user behavior that haven't been tested

## What Claude Should Never Do

- Add features or code not explicitly asked for
- Delete or rename files without confirmation
- Overwrite or edit previous entries in `decisions.md` or `session_log.md`
- Assume — ask if something is unclear
- Lecture — keep it tight

## Agent Guidelines & Guardrails

*Full detail: `docs/agent_behavior_design.md`*

- **Freshness is the model's judgment call, not a hard-coded rotation rule** (`buildBriefPrompt` in `src/lib/prompt.ts` gets prior topics and is told to vary consciously) — don't replace with deterministic rotation logic.
- **Never silently discard completed progress mid-session** — any navigate-away must lead to a write-back or an explicit, informed discard (see exit-confirmation guardrail in `SessionPlayer.tsx`).
- **`repeatWarning` in `generate-brief/route.ts` catches freshness failures** — compares today's topics to the prior session's and surfaces a banner in `PracticeApp.tsx` when identical, since freshness itself is left to model judgment and can fail silently.
- **Errors surface, they don't fail silently** — `generate-brief`/`log-session` return non-200 on failure, client shows a visible error state. Don't add retry/fallback logic unless a specific failure mode is confirmed to need it.
- **The suggested YouTube video is a candidate, not a confirmed match** — generic search + top-result can be wrong (confirmed live). `SessionPlayer.tsx` labels it "Suggested: check it matches [topic]"; `generate-brief/route.ts` searches on the parsed canonical scale name to reduce, not eliminate, the risk.
- **Goal progress is always derived, never hand-edited** — frequency/rating computed live from `session_log`/`practice_items`, shown as two separate numbers. Goals are fully user-owned/editable (including pushing dates later) — no pressure mechanics. Inventory-row goal creation stays date-only + Confirm/Cancel; multi-topic grouping is chat-only (`set_goal`).
- **`goals.title` is unused, inert schema** — `createGoal` inserts an empty placeholder to satisfy a leftover `not null` constraint. Never read or display `title`; goal labels derive from `topicIds`.

## UI Conventions

- **Theme:** shadcn preset in `src/app/globals.css` — change theme variables there only; never add one-off colors.
- **Typography:** Schibsted Grotesk throughout, loaded in `layout.tsx`; bold and tight for titles. Sizes come from the type system comment in `globals.css`: five sizes (14/17/20/24/29) plus 42 for what is read from the stand; use the `text-*` names, never `text-[13px]`. Use semantic heading tags and `font-heading` for titles that aren't headings. Body text is 17px and at least 4.5:1; labels are sentence case, never spaced capitals; numbers that change or line up get `tabular-nums`, except text with `:` or `.` in it (the font widens those).
- **Words:** a widget shows its label, its numbers and its actions. No line that explains how the feature works, repeats a title or tab, or says what a picture already shows. Keep errors, warnings, what a delete does, and labels for screen readers (`sr-only`).
- **Components:** shadcn/ui only, from `src/components/ui/` — reuse before adding a new one; icons from `lucide-react` only. Form inputs without a shadcn component yet (text/date/checkbox) are hand-styled to match: `rounded-md border border-input bg-background px-2.5 py-1.5 text-sm ... focus-visible:ring-2 focus-visible:ring-ring/30` (see `InventoryTable.tsx`'s `inputClass`).
- **Buttons:** every button is `Button` (`src/components/ui/button.tsx`, which holds the full rules). Blue (`default`) is the main thing to do, at most one per card, dialog or bar; `outline` is any other action, a chip or a switch; `ghost` is quiet (cancel, dismiss, icon-only tools); `destructive` is the tap that loses something. Three heights: `sm` 36px in rows, notices, headers and chips, default 40px, `lg` 48px for the screen's one big action and the practice bar. "On" is always the blue tint, from `aria-pressed` or `aria-current="step"`; "done" is a green check. One of a few views is `Segmented`, a number you nudge is `Stepper` (press and hold keeps going; `plain` in the practice bar), a link in text is `textLink`. Never restyle one with `className` (layout classes only). Exceptions: quiz answers, list and menu rows, Google's sign-in button, round buttons in a capsule.
- **Corner radius:** every corner uses a semantic tier defined in `globals.css` (see the "Corner radius system" comment there) — `rounded-surface` for top-level containers (cards, tiles, panels), `rounded-inset` for anything nested inside one (item/goal cards, notices, frames, list rows), `rounded-control` for buttons/inputs/steppers/badges, `rounded-full` for dots and circles. Pick by what the element is, not by size; never use raw `rounded-md/lg/xl` or `rounded-none` on new UI except the documented exceptions (chart marks, chat bubbles, edge-pinned desktop panels, inner segments of a stepper). Change the overall roundness only via `--radius`.
- **Layout:** main screen and session screen share the same fixed-panel shell (sticky header, edge-pinned left/right panels below it) — keep new full-page views consistent with this pattern rather than introducing a new layout shape.

## How The App Works

The **session brief** replaces a plain list: sequenced items, time per item, one variation suggestion per technique item, one YouTube link for the weakest flagged item.

**Core loop:** Notion (source + journal) → plan generation → session chat → log back to Notion (dated entry per item page) + Supabase (item state for future plans)

**Interaction model:**
- Pre-session: open app → chat to build/update inventory → receive session brief → approve/adjust → practice
- Mid-session: optional chat (inventory building via `add_practice_topic` tool, or coaching)
- Post-session (2–3 min): check off items, rate each 1–5, optional note → submit → auto write-back to Notion + Supabase

**Key connection decisions:**
- Notion API: read inventory + append dated session entry to each practiced item's own page
- Supabase: server-side only, all calls in API routes — never imported in client components. `src/lib/supabase.ts` runs every query as the signed-in person and the database's rules pick their rows; the service role key is only for scheduled work, inside `asPerson()`. A new table needs an `owner` column and the "Your own rows" policy (copy `supabase/migrations/20261224_people.sql`)
- Browser storage: anything about a person's practice goes through `src/lib/personStorage.ts`, never plain `localStorage` (device settings only)
- Claude API: two uses — plan generation (structured output) + session chat (tool calls + coaching)
- YouTube Data API v3: one call per plan generation, returns a direct link for the weakest item (not a search query)

## What's Cut or Simplified

- Inventory seeded via chat (not bulk import or form) — fits the existing chat interface
- One YouTube link per session (weakest item only), not one per item
- Notion write-back appends to existing item pages — no new page structure needed

## Parked Beyond Class

- Proactive notifications / reminders (Level 3 autonomy)
- Audio analysis (tempo detection, pitch accuracy)
- Multi-user support
- Teacher plan integration
- Progress dashboard with trends
- Automated plateau detection

*Current build status and next steps: see `docs/session_log.md` (most recent entry).*

## Quality Standards

Good enough to actually use — not just to demo. Clear structure, minimal friction, something that survives contact with a real practice session.

## Standing Technical Notes

- Notion property names are case-sensitive and must match exactly — mismatches produce silent blank values, not errors
