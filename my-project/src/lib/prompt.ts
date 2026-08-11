import { PracticeLogEntry } from './notion';

export function buildBriefPrompt(log: PracticeLogEntry[], previousTopics: string[] = []): string {
  const today = new Date().toISOString().split('T')[0];

  const rows = log
    .map(e => {
      const daysSince = e.lastPracticed
        ? Math.floor((Date.now() - new Date(e.lastPracticed).getTime()) / 86_400_000)
        : 999;
      return `- id: ${e.id} | topic: ${e.topic} | rating: ${e.selfRating}/5 | times: ${e.timesPracticed} | minutes: ${e.totalMinutes} | last: ${e.lastPracticed || 'never'} (${daysSince}d ago) | notes: ${e.notes || 'none'}`;
    })
    .join('\n');

  const previousSessionNote = previousTopics.length
    ? `\nLast session's items: ${previousTopics.join(', ')}`
    : '';

  return `You are a jazz saxophone practice coach. Generate a structured session brief for today's practice.

Today: ${today}
Target session: 30–40 minutes

Practice inventory:
${rows}
${previousSessionNote}

Rules:
1. Prioritize by need to decide WHICH items make today's session: lowest rating → longest gap since last practiced → fewest times practiced
2. Any item not practiced in 5+ days is neglected — include it regardless of rating
3. For technique items (scales, arpeggios, long tones, patterns, chord tones, intervals): add one variation that removes theory calculation from the user — e.g. "Start on the 3rd degree instead of root" or "Play it in Bb then Eb — same fingering shape"
4. For repertoire items (songs, etudes, duets): no variation needed, isTechnique is false
5. Total minutes across all items must be 30–40
6. why field: one sentence explaining why this item is in today's session
7. Maximum 5 items
8. weakestTopic: the topic with the lowest selfRating (use gap as tiebreaker)
9. ORDER the output items as a coherent practice session, not a priority-ranked list: any warm-up item first, any cool-down/warm-down item last, and the remaining technique and repertoire items sequenced between them (technique before repertoire) in priority order. Priority from rule 1 decides which items get in and how much time they get — it does not decide their position in the sequence.
10. If today's selected items would be identical to "Last session's items" (same set, same order), that's a sign the plan has gone stale — deliberately introduce a visible change: swap in a different variation angle for at least one technique item, reorder it, or shift its time allocation. Say what changed in that item's why field.

Output ONLY valid JSON — no markdown, no explanation, no code fences:
{
  "items": [
    {
      "notionId": "<id from inventory>",
      "topic": "<topic name>",
      "minutes": <number>,
      "why": "<one sentence>",
      "isTechnique": <true|false>,
      "variation": "<string, only if isTechnique is true>"
    }
  ],
  "totalMinutes": <number>,
  "weakestTopic": "<topic name>"
}`;
}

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
