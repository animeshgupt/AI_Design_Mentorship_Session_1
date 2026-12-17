# Demo Plan — Jazz Saxophone Practice Coach

---

## audience_focus

**Audience:** Portfolio site (also relevant to hiring managers and coworkers, but portfolio is primary)

**Key achievement:** How the understanding of the problem evolved — starting from "what should I practice today" (decision fatigue, defaulting to comfortable material) into "how do I actually run a good practice session" (structure, sequencing, time-boxing, variation, freshness) — and how that shift drove the **session brief** as the product's central artifact, with Notion, Supabase, the metronome, auto-generated notation, and weak-item surfacing all built specifically to feed and support it.

**Why it matters:** Shows the project isn't a static feature list but a system whose shape changed as real evidence came in — the original idea (pick better material) turned out to be the wrong layer of the problem; the real gap was session management. That reframing is what determined the architecture, not the other way around.

---

## narrative_architecture

**Chosen narrative:** Problem First (evolution of understanding, not a single feature pivot)

- **The pain:** Started from decision fatigue — defaulting to comfortable material instead of what needs work. Initial hypothesis: a Daily Coach that just picks better material each day.
- **Your approach:** Live practice sessions surfaced a deeper gap — even with the "right" material picked, there was no structure: no sequencing, no time-boxing, no variation, no visibility into what had been neglected. The real problem was managing the session, not just choosing its contents.
- **The result:** The session brief became the core artifact — sequenced, time-boxed, varied, and built from logged metrics (rating, minutes, gap since last practiced) — with supporting infrastructure (Notion, Supabase, metronome, notation, YouTube) purpose-built around feeding and executing it.

---

## 3_act_structure

**Act 1 — Setup:** The original problem — decision fatigue leads to defaulting to comfortable material. First hypothesis: a Daily Coach that picks better material each day.

**Act 2 — Confrontation:** Live testing showed picking material wasn't the real gap — even with the right items chosen, sessions had no structure: no sequencing, no time-boxing, no variation, no visibility into what's been neglected. The problem was reframed from *what to practice* to *how to run the session*.

**Act 3 — Resolution:** The session brief became the central artifact — sequenced (warm-up → technique → repertoire → cool-down), time-boxed to a real target, with variation and a weakest-item callout — built from metrics logged every session (rating, minutes, times practiced, gap since last practiced). Supporting infrastructure built specifically to feed it: Notion as source + journal, Supabase as live system memory (`practice_items`, `session_log`) overriding Notion when generating the next brief, the metronome and auto-generated notation to actually run the session, YouTube surfacing for the weakest flagged item.

**Supporting materials:** None captured yet (no screenshots or recordings) — capture these from the running app before recording: (1) inventory/chat view, (2) a generated session brief, (3) the live session player mid-session (metronome + notation), (4) the post-session log/rating screen, (5) the goals summary widget.

---

## demo_outline

*Target runtime: ~6–7 minutes. Six beats. Where no real capture exists yet, a placeholder diagram/description is used — swap for the real screen recording before presenting.*

| # | Beat | On Screen | Say |
|---|------|-----------|-----|
| 1 | **The pain (Act 1 setup)** | No app yet — a simple slide/diagram: "decision fatigue → default to comfortable material." Or open a blank practice log to set the scene. | • "I play sax, and every practice session started the same way: staring at a list, picking whatever felt easiest that day." <br>• "That's decision fatigue — and it quietly means the stuff I actually need to work on never gets touched." <br>• "So my first idea was simple: an AI coach that just tells me what to practice each day." |
| 2 | **First hypothesis, tested live (Act 1 → 2 turn)** | Screen recording: the chat-based inventory view — adding/updating practice topics. | • "I built that — a Daily Coach that picks material based on what's been neglected." <br>• "But when I actually sat down and used it, picking the *right* material wasn't the problem I hit." |
| 3 | **The real gap (Act 2 confrontation)** | Recording of an early, unstructured session — or a simple before/after diagram showing "flat list" vs. "no timing, no sequence, no variation." | • "Even with good material chosen, I had no structure — no warm-up-to-technique-to-repertoire sequence, no sense of how long to spend on each thing, no variation so I wasn't grinding the same drill." <br>• "The actual gap was *running* the session, not just choosing its contents. That reframed the whole project." |
| 4 | **The session brief (Act 3 resolution, part 1)** | Screen recording: a generated session brief — sequenced items, time-per-item, one variation suggestion, the weakest-item YouTube link. | • "That reframing led to the session brief — the core artifact now. It's sequenced, time-boxed, and pulls in a suggested variation and a video for whatever's weakest." <br>• "Every part of it is generated from real logged data, not guesses." |
| 5 | **Running and closing the loop (Act 3, part 2)** | Screen recording: the live session player (metronome, auto-generated notation) → post-session check-off/rating screen. | • "The metronome and notation are built right in, so I'm not tabbing away mid-session." <br>• "When I finish, I rate each item — that writes back to Notion and Supabase, which is what makes next session's brief smarter." |
| 6 | **Why it matters / close** | Screen recording: the goals summary widget on the home screen. | • "The point isn't the feature list — it's that the architecture followed the evidence. Notion, Supabase, the metronome, the goals tracker — all of it exists to feed and support that one central artifact." <br>• "Starting from 'what should I practice' and ending at 'how do I run a good session' is the actual story here." |

---
