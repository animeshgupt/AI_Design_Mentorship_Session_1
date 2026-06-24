# POC Specs — Jazz Saxophone Daily Coach

**Stack:** Next.js + TypeScript, Tailwind + shadcn/ui, Supabase, Claude API (Anthropic SDK), Vercel, secrets in `.env.local`

---

## data_flow_specifications

**Input:**
- Notion practice inventory: all items + metadata per item (topic name, times practiced, last rating, last practiced date, notes, tempo targets)
- Each Notion item has its own page — session history appends there

**Plan generation:**
- Claude API call with full inventory + 5-rule generation logic (from `docs/problem_definition.md`)
- Output: structured JSON — ordered item list, minutes per item, one variation suggestion per technique item, one YouTube video URL for the weakest flagged item
- Tiebreaker order: lowest rating → longest gap → fewest times practiced

**Output to user:**
- Rendered session brief (not raw JSON) — checklist format
- Each item shows: name, suggested time, variation suggestion (if technique item)
- YouTube link displayed for the weakest item

**Post-session input:**
- Check-off per item (practiced / skipped)
- Rating per item (1–5)
- Optional note per item
- Submit triggers two parallel writes

**Write-back on submit:**
1. Append dated block to each *practiced* item's Notion page: date, duration, rating, note
2. Update item state in Supabase: last_rating, last_practiced, times_practiced, tempo_target

---

## integration_specifications

**Notion API:**
- Read: database query → all items + properties
- Write: append block to item page — one entry per practiced item on submit
- Each item page accumulates its own session history over time

**Supabase:**
- Table: `practice_items` — columns: `notion_id`, `topic`, `last_rating`, `last_practiced`, `times_practiced`, `total_minutes`, `tempo_target`, `spaced_repetition_interval`
- Update on submit: upsert by `notion_id`

**Claude API (Anthropic SDK):**
- Use 1: Plan generation — system prompt with generation rules + inventory → structured session brief
- Use 2: Session chat — two modes via tool calls:
  - Inventory building: `add_practice_topic` (writes to Notion), `update_practice_topic` (updates existing item)
  - Mid-session coaching: conversational, references current plan and log

**YouTube Data API v3:**
- One call per plan generation
- Query: topic name of weakest flagged item
- Return: direct video URL (not a search query)
- Key stored in `.env.local` as `YOUTUBE_API_KEY`

---

## quality_risk_testing_specifications

**Primary test (session structure):**
- Does the generated brief feel like a session, not a list?
- Is the sequence logical (warmup → technique → repertoire)?
- Does time allocation add up to the session target (30–40 min)?
- Is the variation suggestion actionable without requiring theory knowledge?

**Inventory test:**
- Can you add items via chat and see them appear in Notion within the same session?
- Does the plan update when new items are added?

**Write-back test:**
- After submitting a post-session log, does each practiced item's Notion page show a new dated entry?
- Does Supabase reflect the updated state?

**YouTube test:**
- Is the surfaced video relevant to the flagged item's topic?
- Is it a direct link, not a search query?

---

## human_in_loop_requirements

1. **Pre-session:** User reviews and optionally adjusts the session brief before starting
2. **Post-session:** User checks off items, assigns ratings, adds optional notes — 2–3 min max
3. **On demand:** User initiates chat for inventory building or mid-session coaching

All other system actions (plan generation, Notion write-back, Supabase update, YouTube fetch) are fully autonomous.

---

## success_criteria

Open app → build/update inventory via chat → receive structured session brief (ordered, timed, with variations + YouTube link) → practice → submit log in under 3 min → see dated entry in each practiced item's Notion page.

Total overhead per session: under 5 minutes.
