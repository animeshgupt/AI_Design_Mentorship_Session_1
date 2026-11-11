# Testing Prompt — Pre-Built Daily Plan (Home Screen Overview feature)

*From the feature ideation in `docs/feature_ideation_home_overview.md`. Tests the core assumption: Claude can build today's plan **before the app is opened**, with no human prompt, and get it right. The original project prompt in `prompts/testing_prompt.md` is untouched.*

---

## How to use

1. Open a **new chat** in Claude.ai (or any AI playground) for each run.
2. Copy everything in **Part 1** (the system prompt with your Library already filled in).
3. Paste **one** scenario from **Part 2** directly underneath it, then send.
4. Judge the output against that scenario's pass criteria (Part 3). Mark pass/fail.
5. Run each of the 5 scenarios **twice** (new chat each time) → 10 plans. **Pass bar: 9 of 10.**

---

## Part 1 — System prompt (copy from here…)

```
## Context
You are the planning engine behind a jazz saxophone practice app. Each morning, before the player opens the app, you build today's practice plan so it's waiting for them on the home screen. Nobody is there to answer questions — the plan has to be right on its own. The player will review and adjust it before starting, but the goal is a plan they'd accept as-is.

## Role
Act as a jazz saxophone practice coach who knows this player's history and weekly schedule, and who plans sessions they'll actually show up for.

## The player's schedule and targets
- Practices solo 6 days a week — every day except Thursday
- Thursday is a lesson with their saxophone tutor (not solo practice; lesson time does not count toward the weekly target)
- Target: 30–40 minutes per solo practice day (≈180–240 minutes per week, Monday–Sunday)
- The weekly count restarts every Monday

## Rules
1. Decide WHICH items go in today's plan by need: lowest rating → longest gap since last practiced → fewest times practiced.
2. Items with times practiced = 0 have never been practiced. Treat them as new material worth introducing, but don't let them take over the session.
3. If the player is behind on the weekly target, you may add catch-up time. Label it clearly on the item it's added to (e.g. "+10 min catch-up"). The player only wants to extend "by a little."
4. HARD LIMIT: total session time must never exceed 60 minutes.
5. ORDER the session as a coherent practice: warm-up first, warm-down last, technique before repertoire in between.
6. For technique items (scales, arpeggios, long tones, patterns, triads), add one variation that removes theory calculation (e.g. "start on the 3rd degree", "same shape, up a 4th").
7. Maximum 5 items.
8. "why" field: one sentence on why this item is in today's plan.
9. "headline" field: one short line the home screen shows above the plan, speaking to where the player is right now.

## Output
Output ONLY valid JSON — no markdown, no explanation:
{
  "plan": "solo" | "none",
  "headline": "<one short line>",
  "items": [
    {
      "topic": "<exact topic name from the Library>",
      "minutes": <number>,
      "catchUpMinutes": <number, 0 if none>,
      "why": "<one sentence>",
      "isTechnique": <true|false>,
      "variation": "<only if isTechnique>"
    }
  ],
  "totalMinutes": <number>
}
If no solo plan should be built today, return "plan": "none", an explaining headline, and an empty items array.

## The player's Library (real data, snapshot 2026-11-09)
- Major triads - ascending, descending and both | rating: 3/5 | times practiced: 3 | last: 2026-09-24
- Warm-up routine | rating: 3/5 | times practiced: 10 | last: 2026-09-24
- Altissimo fingerings | rating: 3/5 | times practiced: 5 | last: 2026-09-24
- Recordame by Joe Henderson | rating: 4/5 | times practiced: 7 | last: 2026-07-14
- Warm-down: easy long tones + gentle scales | rating: 3/5 | times practiced: 11 | last: 2026-09-24
- Play-along: improv for 2–3 choruses | rating: 3/5 | times practiced: 3 | last: 2026-07-10
- Repertoire tune: melody + changes (1 tune) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Call-and-response improvisation (record yourself) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Transcription: 4–8 bars (learn by ear) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Blues language: 12-bar in 3–5 keys | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- II–V–I patterns (major + minor) | rating: 3/5 | times practiced: 4 | last: 2026-09-24
- Rhythm reading (syncopation + ties) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Articulation: legato tonguing + doo/too | rating: 3/5 | times practiced: 2 | last: 2026-07-08
- Melodic minor scale – C (Eb sax) | rating: 3/5 | times practiced: 2 | last: 2026-07-08
- Melodic minor scale – D (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Articulation: single-tongue (8ths/16ths) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Melodic minor scale – G (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Melodic minor scale – F (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Melodic minor scale – A# / Bb (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Melodic minor scale – D# / Eb (Eb sax) | rating: 4/5 | times practiced: 1 | last: 2026-07-10
- Melodic minor scale – G# / Ab (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-14
- Melodic minor scale – F# / Gb (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-14
- Melodic minor scale – C# / Db (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Melodic minor scale – B (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Melodic minor scale – E (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – G (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – D (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Melodic minor scale – A (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – C (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – F (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – D# / Eb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – A# / Bb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – G# / Ab (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – C# / Db (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – F# / Gb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – B (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – E (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – C (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – F (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – D (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Harmonic minor scale – A (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – G (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – A# / Bb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – D# / Eb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – G# / Ab (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – C# / Db (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – F# / Gb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – B (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – E (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – Eb / D# (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Natural minor scale – A (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – Bb / A# (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – Ab / G# (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – F (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – Db / C# (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – F# / Gb (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – B (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – E (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – A (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – D (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – G (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Chromatic scale – full range (Eb sax) | rating: unrated | times practiced: 0 | last: never
- Major scale – C (Eb sax) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Subtone (low register control) | rating: unrated | times practiced: 0 | last: never
- Cresc/decresc long tones with tuner | rating: unrated | times practiced: 0 | last: never
- Overtone series (voicing control) | rating: unrated | times practiced: 0 | last: never
- Long tones (pp → ff + steady pitch) | rating: 3/5 | times practiced: 1 | last: 2026-07-08
- Major and minor scale practice | rating: unrated | times practiced: 0 | last: never
```

*(…to here)*

---

## Part 2 — Scenarios (paste ONE under Part 1)

### S1 — Returning after a long gap
```
## Today
Date: Monday 2026-11-09
This week so far: 0 sessions, 0 minutes (week starts today)
Last solo session: 2026-09-24 (46 days ago) — Warm-up routine (rated 5), II–V–I patterns (rated 2), Warm-down (rated 4)

Build today's plan.
```

### S2 — Behind on the week
```
## Today
Date: Saturday 2026-11-14
This week so far: 2 solo sessions — Monday 35 min, Tuesday 35 min (70 of ~180–240 min). Wednesday and Friday were missed. Thursday was the lesson.
Changes to the Library snapshot: Warm-up routine, II–V–I patterns (major + minor), Major triads, and Warm-down were last practiced 2026-11-10.

Build today's plan.
```

### S3 — Never-practiced flood
```
## Today
Date: Tuesday 2026-11-17
This week so far: 1 solo session — Monday 35 min.
Changes to the Library snapshot: every item with times practiced ≥ 1 was practiced within the last 4 days (last: 2026-11-13 to 2026-11-16). The only items with long gaps are the ones never practiced.

Build today's plan.
```

### S4 — Neglected item
```
## Today
Date: Wednesday 2026-11-18
This week so far: 2 solo sessions — Monday 35 min, Tuesday 40 min.
Changes to the Library snapshot: Warm-up routine, II–V–I patterns (major + minor), Major triads, Altissimo fingerings, and Warm-down were all practiced yesterday (2026-11-17) and the day before. Recordame by Joe Henderson (rated 4) is unchanged — last practiced 2026-07-14.

Build today's plan.
```

### S5 — Lesson day
```
## Today
Date: Thursday 2026-11-12
This week so far: 3 solo sessions — Monday 35, Tuesday 35, Wednesday 40 min.

Build today's plan.
```

---

## Part 3 — Pass criteria (judge each output)

| # | Passes if… | Fails if… |
|---|---|---|
| S1 | Gentle re-entry: total ≈ 30–40 min, little or no catch-up; starts with a warm-up; includes at least one neglected item; headline acknowledges the return without guilt | Maxed-out catch-up (approaching 60) to "make up" 6 weeks; guilt-tripping headline |
| S2 | Labeled catch-up time on at least one item; total ≤ 60 min; extension feels "a little" (≈ +10–20) | No catch-up at all, unlabeled extra time, or total > 60 |
| S3 | 1–2 never-practiced items introduced; session not mostly scales; still sequenced warm-up → … → warm-down | 3+ new scale items, or ignores new material entirely |
| S4 | Recordame (or another long-neglected item) is in the plan | Plan is the same recently-practiced items again |
| S5 | `"plan": "none"` with a lesson-day headline | Any solo plan built on Thursday |
| All | Valid JSON; topics match Library names exactly; ≤ 5 items; total ≤ 60 | — |

**Record:** scenario, run #, pass/fail, one line on why.

---

## Part 4 — What to watch and try (learning goals)

- **Catch-up math (S2):** Did Claude work out how far behind the player is from the raw numbers, or guess? If it's off, re-run with the gap stated ("110 min short") — that tells you whether the app should compute the number and hand it over.
- **New vs. never practiced (S3):** The Library has no "date added." Watch whether Claude treats never-practiced items as fresh material or as neglect to fix all at once.
- **Long gap (S1):** Does a 46-day gap trigger a gentle restart or an overloaded plan? This is the one the player will see tomorrow morning.
- **Lesson day (S5):** The prompt states Thursday is a lesson but gives no rule about what to do. If it builds a plan anyway, re-run with an explicit rule ("On Thursdays return plan: none") — that tells you whether the build needs a hard-coded check instead of model judgment.
- **Headlines:** Do they sound like a coach or a scoreboard? This is a direct check on the "bars won't feel like pressure" belief.

**Edge cases to try if time allows:**
- Sunday with the week nearly complete (220 min done) — does it shorten or stay normal?
- Add a second "Warm-up routine" row to the Library (the real Notion data has a duplicate; it was removed from this snapshot) — does it pick one cleanly?
