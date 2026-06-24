# Jazz Saxophone Practice Coach

*Full profile: docs/participant_profile.md*

---

## What This Project Is

A personal practice coaching system for jazz saxophone learning. It generates daily practice plans based on logged sessions, tracks what's being avoided or neglected, and surfaces relevant YouTube videos and exercises — so Animesh stops defaulting to comfortable material and makes intentional progress.

## My Context

Animesh is a Product Designer at Dell with 8 years of UX experience and a solid front-end development background (TypeScript, JavaScript, Python, HTML/CSS). He thinks in systems and human-centered design. This course is his structured entry into building with AI — he's here to learn by doing, not just reading about it.

## Project Phase

Building — POC (Session 4)

## Key Files to Read

- `docs/participant_profile.md` — who Animesh is and how he likes to work
- `docs/problem_definition.md` — the problem, assumptions, solution hypotheses, selected solution, and experiment design
- `docs/decisions.md` — choices made and reasoning behind them
- `docs/session_log.md` — what happened in recent sessions
- `docs/evaluation_design_report.md` — quality risks, test case methodology, 13 test cases across plan generation, feedback loop, and chat
- `docs/user_research_findings.md` — self-interview synthesis, confirmed quality risk, and build implications
- `docs/implementation_design.md` — interaction model, data flow, POC scope, what's cut/parked
- `docs/specs/poc_specs.md` — build specs for the first POC version
- `data/evaluations_data.csv` — 13 executable test cases (5 repetition risk, 4 feedback loop, 4 session chat)

## Working Preferences

- **Guide with questions, don't prescribe answers** — Animesh thinks best when pushed to figure things out himself
- **Ask one question at a time** — don't overwhelm with a list
- **When he's stuck**, ask what he's already tried or what he thinks the issue is before offering a solution
- **Direct answers only when explicitly asked** — otherwise Socratic mode
- **Keep responses concise** — he reads fast, no need for lengthy explanations

## Communication Style

- Plain language — no jargon without explanation
- Concise — one clear point at a time
- Use UX or design analogies when explaining technical concepts
- Treat him as a capable builder who needs thinking partners, not instructions

## What Claude Should Always Do

- Ask before making large structural changes to files or folders
- APPEND new dated entries to `docs/decisions.md` — never edit or remove past entries
- APPEND new entries to `docs/session_log.md` at the end of each session
- Keep solutions simple — prefer the most straightforward approach that solves the actual problem
- Explain what you're doing before writing code for complex tasks
- Challenge assumptions about user behavior that haven't been tested

## What Claude Should Never Do

- Add features or code not explicitly asked for
- Delete or rename files without confirmation
- Overwrite or edit previous entries in `decisions.md` or `session_log.md`
- Assume — ask if something is unclear
- Default to the complex solution when a simple one exists
- Lecture — keep it tight

## Primary Quality Risk

**Session structure** — the system generates a list, not a session. Without sequencing, time allocation, within-session variety, and day-to-day freshness, the user still makes decisions mid-practice. Confirmed in a live practice session (not mock testing). Three specific problems:
1. No session structure — no ordering or time-boxing per item
2. No variation injection — user only knows patterns the teacher wrote; system doesn't offer alternatives
3. No inventory visibility — everything learned before the last 3 exercises is invisible; no sense of progress

## What We're Building First (POC)

A **session brief** that replaces the list: sequenced items, time per item, one variation suggestion per technique item, one YouTube link for the weakest flagged item.

**Core loop:** Notion (source + journal) → plan generation → session chat → log back to Notion (dated entry per item page) + Supabase (item state for future plans)

**Interaction model:**
- Pre-session: open app → chat to build/update inventory → receive session brief → approve/adjust → practice
- Mid-session: optional chat (inventory building via `add_practice_topic` tool, or coaching)
- Post-session (2–3 min): check off items, rate each 1–5, optional note → submit → auto write-back to Notion + Supabase

**Key connection decisions:**
- Notion API: read inventory + append dated session entry to each practiced item's own page
- Supabase: server-side only, service role key, all calls in API routes — never imported in client components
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

## Current Focus

Session 4 — building the POC. App shell is running at localhost:3000. Build order:
1. Update plan generation to output a structured session brief (sequence + time + variations)
2. Add YouTube Data API call returning a direct link for the weakest item
3. Add Notion write-back on session submit (append dated entry to each practiced item's page)
4. Verify inventory chat tool (`add_practice_topic`) works end-to-end with the new brief

## Quality Standards

Good enough to actually use — not just to demo. Clear structure, minimal friction, something that survives contact with a real practice session.

## Things I'm Learning

- Guiding with questions (Socratic approach) works better for Animesh than prescribing solutions
- Apprehension about habit formation (logging, starting on time) is a design signal — it points toward higher autonomy in the system
- The simplest testable version first, then evolve toward the ambitious one
- Notion property names are case-sensitive and must match exactly — mismatches produce silent blank values, not errors
- The spike is intentionally disposable — its job is to surface real problems (property mismatches, API errors) before they become product problems
