# Implementation Design — Jazz Saxophone Daily Coach

---

## learning_since_last_interaction

**carried_forward_summary:**
- Spike confirmed the core generation logic works: Notion → plan generation → session chat → feedback logging → Supabase recording. Priority rules (rating → gap → times practiced) correctly surfaced low-rated and neglected items within a 30–40 min session.
- Evaluation gap: video surfaced as a search query rather than a direct link — needs YouTube Data API returning a link, not a prompt.
- User research (self-interview, live practice session today) shifted the quality risk entirely. The plan generation logic is sound; the session experience is not.

**updated_quality_risk_focus:**
Session structure risk — the system generates a list, not a structured session. Without sequencing, time allocation, within-session variety, and day-to-day freshness, the user still makes decisions mid-practice. Three specific problems confirmed:
1. No session structure — no ordering or time-boxing per item
2. No variation injection — user only knows the patterns the teacher wrote; system doesn't offer alternatives
3. No inventory visibility — everything learned before the last 3 exercises is invisible; no sense of accumulated progress

**updated_core_loop:**
Notion (source + journal) → plan generation → session chat → log back to Notion (human-readable journal) + Supabase (system memory for future plan generation)

---

## delivery_context_design

**where_it_fits:**
Laptop, at the start of a practice session. Replaces the workbook as the first thing opened. The workbook becomes a reference, not the trigger.

**interaction_model:**
- **Pre-session:** Open app → receive structured session brief (ordered items, time allocation per item, one variation suggestion per technique item) → approve or adjust → begin
- **During session:** Optional chat with the coach — ask for alternative approaches, get unstuck, query theory (e.g. "what's the 5 of Bb major")
- **Post-session (2–3 min):** Check off practiced items, rate each (1–5), optional note per item → submit

**agency_vs_autonomy:**
- Plan generation: fully autonomous — system decides order, time, and variations without asking
- Plan approval: user reviews and adjusts before starting (agency at a high-stakes point)
- Session chat: user-initiated, on demand
- Post-session log: manual input (check-offs + ratings), but Notion write-back and Supabase update happen automatically on submit
- Notion journal entry: fully autonomous — system formats and writes it without user involvement

**user_touchpoints:**
1. Review and approve/adjust the session brief before practicing
2. Check off items and rate them after the session
3. Optional: chat mid-session

---

## data_flow

**main_path:**
1. User opens app → system reads practice inventory from Notion (all items + their pages)
2. Claude generates a structured session brief: ordered items, time allocation per item, one variation suggestion per technique item
3. User reviews and approves/adjusts the brief
4. User practices → optional mid-session chat (inventory building or coaching)
5. User checks off items + rates each (1–5) + optional note → submits
6. System writes dated session entry to each practiced item's Notion page (journal write-back)
7. System updates item state in Supabase (rating, gap, times practiced) → drives tomorrow's plan

**external_connections:**
- **Notion API** — read: practice inventory (all items + metadata); write: append dated session entry to each item's page. Each item in the Notion database has its own page; session history accumulates there.
- **Supabase** — item state store: last rating, last practiced date, times practiced, tempo targets. Drives plan generation logic (rating → gap → times practiced tiebreaker).
- **Claude API (Anthropic SDK)** — plan generation + session chat. Chat handles two modes: inventory building (add items to Notion via tool call) and mid-session coaching (alternatives, theory queries, getting unstuck).
- **YouTube Data API v3** — returns a direct video link matched to the weakest flagged item in today's plan. Surfaced automatically, not as a search query.

**human_judgment_points:**
1. Review and approve/adjust the session brief before practicing
2. Check-off + rating submission after the session (2–3 min max)
3. Chat is on-demand — user initiates when stuck or adding inventory

---

## poc_scope_definition

**build_first_target:**
Session brief — a structured plan with sequenced items, time allocation per item, one variation suggestion per technique item, and one YouTube video link for the weakest flagged item.

**core_path_only:**
1. User opens app → chats to build/update practice inventory (adds items to Notion via tool call)
2. System generates structured session brief from inventory
3. User approves/adjusts → practices
4. User checks off items + rates (1–5) + optional note → submits
5. System appends dated session entry to each practiced item's Notion page
6. System updates item state in Supabase

**feature_justification:**
- Chat-based inventory tool: prerequisite — without inventory, the brief has nothing real to work with
- Notion write-back: closes the loop — future sessions can see what happened; essential to the system's memory
- YouTube link: direct test of whether the system can surface relevant content automatically (already partially built in spike)

**simplified_elements:**
- Inventory seeded via chat (not a bulk import or form) — fits naturally into the existing chat interface
- One YouTube link per session (for the weakest item only) — not one per item
- Notion write-back appends to the item's existing page — no new page structure needed

**definition_of_done:**
Open the app → use chat to add practice inventory → receive a structured session brief (ordered items, time per item, one variation per technique item, one YouTube link) → practice → check off items with ratings → see a dated entry appear in each practiced item's Notion page.

**future_state_beyond_class:**
- Proactive notifications / reminders to practice (Level 3 autonomy)
- Audio analysis (tempo detection, pitch accuracy) from recorded sessions
- Multi-user support
- Teacher plan integration (pulling directly from teacher's notes)
- Progress dashboard with trends over time
- Automated plateau detection

---

## implementation_approach

Build in this order:
1. Update plan generation to output a structured session brief (sequence + time + variations) — this is the quality risk core
2. Add YouTube Data API call to return a direct link for the weakest item
3. Add Notion write-back on session submit (append dated entry to each item's page)
4. Verify inventory chat tool (`add_practice_topic`) works end-to-end with the new brief

Full specs in `docs/specs/poc_specs.md`.
