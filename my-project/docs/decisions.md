# Decisions Log

Append-only. Each entry records a decision, the reasoning behind it, and any alternatives considered.

---

## 2026-06-23 — Session 3 / Pre-Session 4 Work

**Decision: Quality risk reframed from repetition to session structure**
- Old risk: plan collapses into the same items day after day (repetition)
- New risk: system generates a list, not a structured session — user still makes decisions mid-practice about order, time, and approach
- Reason: surfaced during a live practice session today. Repetition was theoretical; session structure was felt firsthand. Three specific gaps confirmed: no sequencing/time-boxing, no variation injection, no inventory visibility.
- Implication: build the session brief first, not a freshness rule

**Decision: Inventory built via chat, not a form or bulk import**
- Alternatives considered: manual form entry, CSV import
- Reason: the chat interface already exists and `add_practice_topic` tool already works. Conversational inventory building fits how Animesh actually works — he can tell the coach what he's practiced and it writes it to Notion naturally.

**Decision: Notion write-back appends to each item's own page**
- Alternative: write a single session summary page
- Reason: practice history lives with the item it belongs to. Future sessions can pull an item's full history without cross-referencing a separate log. Simpler schema, more useful structure.

**Decision: Supabase switched to server-side pattern with service role key**
- Old pattern: `NEXT_PUBLIC_SUPABASE_ANON_KEY` in a single shared client, imported in client components
- New pattern: `SUPABASE_SERVICE_ROLE_KEY` (no NEXT_PUBLIC_ prefix), client only imported in API routes
- Reason: `NEXT_PUBLIC_` prefix bundles the key into client-side JS. Service role key must never reach the browser. Rule going forward: if you need Supabase in a component, create an API route instead.

**Decision: One YouTube link per session (weakest item only)**
- Alternative: one link per technique item
- Reason: keeps the brief focused. One well-matched video is more actionable than several. Can expand later once the pattern is established.

**Decision: Parked beyond class — notifications, audio analysis, multi-user, teacher plan integration, progress dashboard, plateau detection**
- Reason: all are desirable but none test the primary quality risk. Session 4 is about proving the session brief concept works. These expand scope without changing what we learn.

---

## 2026-07-08 — UI Overhaul

**Decision: Chat-driven plan edits use a propose-then-confirm pattern, never silent auto-apply**
- Alternative: let the coach directly mutate today's plan when it detects an edit request in conversation
- Reason: an LLM silently changing what you're about to practice based on a text interpretation is too risky to trust blindly — a structured proposal card (topic/action/reason) with explicit Accept/Reject keeps the user in control while still letting the coach act
- Implication: required switching the chat API's response stream from raw text to NDJSON so proposal events and prose text can be distinguished mid-stream

**Decision: Mid-session plan edits stay local to the session player, not synced back to the main screen**
- Alternative: keep one shared `brief` state and have the session player mutate it directly
- Reason: session logging (`SessionFeedback`) only ever needs practiced-items' minutes keyed by Notion ID, not the live edited item list — no correctness reason to entangle session-in-progress state with the pre-session plan state
- Implication: editing the item currently being timed (remove or swap) resets the running timer, since it's now a different task than what was being measured

**Decision: New Supabase `session_log` table for streak/history tracking**
- Alternative: derive streak/history from Notion's per-item `Last Practiced` date
- Reason: Notion only stores the single most recent practice date per item, overwritten on every log — it can't reconstruct a month of history. A dedicated log table (one row per practiced item per session) is required for any real calendar/streak view.
- Note: `supabase-js` can't run DDL, so the table has to be created once manually via the SQL migration file — the app degrades gracefully (shows a setup hint instead of erroring) until that's done

**Decision: Auto-generate sheet music notation before falling back to manual upload**
- Alternative: always require a manually uploaded image
- Reason: most technique items (scales, arpeggios) can be parsed from their topic name and rendered correctly with proper Eb alto sax transposition — removing the upload step entirely for the common case. Manual upload remains as a fallback for anything that can't be parsed (repertoire, ambiguous topics) or where the auto-generated version is wrong.

**Decision: Identical fixed-panel app shell on both the main screen and session screen**
- Alternative: let the session (practicing) screen have its own distinct, simpler layout
- Reason: consistency — once the main screen's pattern (sticky header, fixed edge-pinned side panels below it) was established, carrying it into the session screen made the app feel like one coherent tool rather than two different UIs stitched together
