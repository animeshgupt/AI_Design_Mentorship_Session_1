# User Research Findings — Blue Bridge

---

## conversations_summary

**Who:** The app's owner (self-interview) — the target user, 3–4 sessions/week, 30–40 min per session, preparing for weekly teacher reviews.
**Context:** Self-interview conducted after a real practice session where the problem surfaced firsthand. Single participant; directional signal, not proof.

---

## per_conversation_insights

### Conversation 1 — the owner (self)

**Current workflow:**
- Implicit structure: warmup (scales) → technique (long tones) → etude → songs
- Specific choices within each category made in the moment
- Organizing principle is "be ready for my teacher," not long-term development
- Time allocation driven by enjoyment — hard, repetitive work gets systematically under-practiced

**Pain points:**
1. **Structural drift** — "where am I, should I be practicing this or moving to the next"
2. **Sound frustration** — hitting a wall and not knowing how to get through it
3. **Approach exhaustion** — only knows the one way the teacher wrote in the book; loops the same pattern because variations aren't known, not because repetition is chosen
4. **Theory gap** — working out scale variations (3, 5, 7, 6, 9, 11) requires music theory calculation that pulls the player out of playing mid-session
5. **Inventory invisibility** — workbook only shows the last 3 exercises; everything learned before that is invisible, no sense of progress

**Current solutions / next best alternative:**
- Workbook + sheet music for etude/duet
- Falls short: only shows the tail of the queue, no variation, no progress signal, no structure beyond "last 3 items"

**Quality risk connection:**
- System as built doesn't help — it generates a list but not a session
- Critical missing piece: the full exercise inventory hasn't been fed in, so the system can't pull from everything learned

---

## cross_conversation_synthesis

**Quality risk validated?**
Yes — session structure risk is real and was felt in a live practice session today. The problem is not hypothetical.

**Core finding:**
What's needed isn't a daily plan — it's a **session brief**:
- What to practice today, in order, with time allocations
- Why each item is in today's session (neglected, weak, due for review)
- A variation to try if the standard approach gets stale
- Where this fits in overall development
- What's already been mastered (progress visibility)

**Three distinct problems confirmed:**
1. **No session structure** — sequencing and time-boxing are still on the user mid-session
2. **No variation injection** — user only knows patterns the teacher wrote; system doesn't offer alternatives or apply patterns to other scales
3. **No inventory visibility** — everything learned before the last 3 exercises is invisible; no sense of accumulated progress

**What surprised you / challenged an assumption:**
- The "laziness" framing was wrong — it's a theory knowledge gap. Working out variations requires calculating scale degrees mid-session, which is cognitively expensive. The system could remove that friction entirely by doing the math.
- Repetition isn't the primary risk — approach exhaustion and invisible inventory are. Repetition is a symptom of not knowing alternatives, not a standalone problem.

---

## implications_for_build

1. **Feed the full inventory** — all exercises learned with the teacher need to be in Notion before the system can generate meaningful sessions. Without this, the plan only reflects recent items.

2. **Generate a session brief, not a list** — each plan should include: ordered sequence, time allocation per item, and reason for inclusion (why today).

3. **Inject variations** — for technique items (scales, patterns), the system should offer alternative starting points and patterns (e.g., "you've been playing this ascending from root — try starting on the 3, then the 5"). Remove the theory calculation from the user.

4. **Show accumulated progress** — the plan should surface what's already been mastered alongside what needs work. Progress visibility is part of what keeps sessions feeling meaningful.

5. **Defer: sound frustration handling** — hitting a wall and not knowing how to get through it is a real pain point but a harder problem. Flag for later; don't try to solve it in the current build.
