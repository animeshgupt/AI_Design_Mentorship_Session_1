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
