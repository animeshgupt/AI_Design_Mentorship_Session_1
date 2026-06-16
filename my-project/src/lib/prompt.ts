import { PracticeLogEntry } from './notion';

export function buildCoachPrompt(log: PracticeLogEntry[]): string {
  const rows = log
    .map(e => `| ${e.topic} | ${e.timesPracticed}x | ${e.totalMinutes} | ${e.lastPracticed} | ${e.selfRating}/5 | ${e.notes} |`)
    .join('\n');

  return `You are my personal jazz saxophone practice coach. Your job is to generate a focused daily practice plan based on my recent practice log.

### My Goals
- Practice every day (30–40 minutes minimum)
- Improve weak areas before reinforcing strong ones
- Build toward jazz improvisation — specifically ii-V-I progressions in all 12 keys
- Keep sessions fresh by mixing fundamentals, repertoire, and new material

### My Practice Log (last 7 days)

| Topic | Times Practiced | Total Minutes | Last Practiced | Self-Rating (1–5) | Notes |
|---|---|---|---|---|---|
${rows}

### Instructions
Using this log, generate today's practice plan. Follow these rules:
1. **Prioritize by need** — rank topics in this order:
   a. Lowest self-rating first
   b. If ratings tie, longest gap since last practiced wins
   c. If gap also ties, fewest times practiced wins
   Use total minutes as context: a low rating with high minutes ("shaky despite effort") needs a different approach than a low rating with low minutes ("just under-practiced") — note which it is.
2. **Suggest time allocation** — session should total 30–40 minutes
3. **Flag anything neglected** — if something hasn't been touched in 3+ days, call it out explicitly
4. **Suggest one YouTube search query** — relevant to the weakest area in today's plan, from jazz saxophone teaching channels
5. **Keep it simple** — a short list I can check off, not a lecture

### Output Format

**Today's Practice Plan**

Priority | Topic | Suggested Time | Why
--- | --- | --- | ---
[list here]

**Neglect Alert:**
[any topics not practiced in 3+ days]

**Recommended Video Search:**
[one search query + which channel to look on]

**One Thing to Watch:**
[any pattern you notice in my log worth flagging]`;
}
