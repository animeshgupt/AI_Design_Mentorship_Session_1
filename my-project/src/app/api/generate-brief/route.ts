import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { fetchPracticeLog } from '@/lib/notion';
import { fetchPracticeItemStates } from '@/lib/practiceItems';
import { buildBriefPrompt } from '@/lib/prompt';
import { fetchSessionLog } from '@/lib/sessionLog';
import { parseTechniqueItem, writtenKeyName } from '@/lib/notation';

// Haiku doesn't reliably hit the 30-40 min target it's asked for in the
// prompt — scale item minutes toward the midpoint deterministically instead
// of trusting the model's arithmetic.
function normalizeMinutes(items: any[], min = 30, max = 40, target = 35): any[] {
  const sum = items.reduce((s, i) => s + i.minutes, 0);
  if (sum >= min && sum <= max) return items;

  const scale = target / sum;
  const scaled = items.map(i => ({ ...i, minutes: Math.max(1, Math.round(i.minutes * scale)) }));

  const diff = target - scaled.reduce((s, i) => s + i.minutes, 0);
  if (diff !== 0) {
    const largest = scaled.reduce((maxI, i, idx, arr) => (i.minutes > arr[maxI].minutes ? idx : maxI), 0);
    scaled[largest] = { ...scaled[largest], minutes: Math.max(1, scaled[largest].minutes + diff) };
  }

  return scaled;
}

async function fetchYouTubeLink(topic: string): Promise<{ url: string; title: string } | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return null;

  // Search on the parsed, canonical scale/arpeggio name (e.g. "F# melodic minor scale")
  // rather than the raw topic string where possible — the raw string can carry workbook
  // annotations or looser phrasing that makes the search less specific than it could be.
  const parsed = parseTechniqueItem(topic);
  const searchTerm = parsed ? parsed.label : topic;
  const q = encodeURIComponent(`${searchTerm} jazz saxophone`);
  const endpoint = `https://www.googleapis.com/youtube/v3/search?part=snippet&q=${q}&type=video&maxResults=1&key=${key}`;

  try {
    const res = await fetch(endpoint);
    const data = await res.json();
    const item = data.items?.[0];
    if (!item) return null;
    return {
      url: `https://www.youtube.com/watch?v=${item.id.videoId}`,
      title: item.snippet.title,
    };
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const notionLog = await fetchPracticeLog();

    if (!notionLog.length) {
      return NextResponse.json(
        { error: 'No practice items found. Add some via the chat first.' },
        { status: 400 }
      );
    }

    // Supabase practice_items is the system-memory source of truth for state
    // used in plan generation; Notion's own fields are the fallback for items
    // that haven't been practiced (and thus written to Supabase) yet.
    const states = await fetchPracticeItemStates();
    const log = notionLog.map(entry => {
      const state = states[entry.id];
      if (!state) return entry;
      return {
        ...entry,
        selfRating: state.lastRating,
        lastPracticed: state.lastPracticed,
        timesPracticed: state.timesPracticed,
        totalMinutes: state.totalMinutes,
      };
    });

    // Last session's topic set — gives the freshness rule (prompt.ts rule 10) something to
    // compare against, and lets us flag an identical repeat in the UI (see repeatWarning below).
    const { rows: recentSessionRows } = await fetchSessionLog(14);
    const mostRecentDate = recentSessionRows[0]?.practiced_at;
    const previousTopics = mostRecentDate
      ? [...new Set(recentSessionRows.filter(r => r.practiced_at === mostRecentDate).map(r => r.topic))]
      : [];

    const client = new Anthropic();
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [{ role: 'user', content: buildBriefPrompt(log, previousTopics) }],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '';
    // Strip markdown code fences if Claude wraps the JSON
    const jsonStr = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const brief = JSON.parse(jsonStr);

    brief.items = normalizeMinutes(brief.items);
    brief.totalMinutes = brief.items.reduce((s: number, i: any) => s + i.minutes, 0);

    const logById = Object.fromEntries(log.map(e => [e.id, e]));
    brief.items = brief.items.map((item: any) => {
      // The key drives the written notation — drop anything that isn't a plain key name rather
      // than render wrong notes; the player then just shows no notation for that item.
      const key: string | undefined =
        typeof item.key === 'string' && /^[A-G](#|b)?$/.test(item.key.trim()) ? item.key.trim() : undefined;

      // The model writes {key} instead of naming keys (prompt rule 3). Fill it with the alto's
      // written key — the same name the notation uses — so the text can never contradict the staff.
      const fillKey = (text?: string) =>
        text?.replace(/\{key\}(\s+minor)?/gi, (_match: string, minor?: string) => {
          const name = key ? writtenKeyName(key, !!minor) : null;
          return name ? `${name}${minor ?? ''}` : `today's key${minor ?? ''}`;
        });

      return {
        ...item,
        key,
        why: fillKey(item.why),
        variation: fillKey(item.variation),
        sheetMusicUrl: logById[item.notionId]?.sheetMusicUrl ?? '',
      };
    });

    const youtube = brief.weakestTopic
      ? await fetchYouTubeLink(brief.weakestTopic)
      : null;

    // Validation check for the freshness guideline (prompt.ts rule 10): the model is trusted to
    // vary the plan on its own, but if today's set is identical to last session's regardless,
    // surface that to the user rather than let it pass silently.
    const todayTopics = new Set(brief.items.map((i: any) => i.topic));
    const repeatWarning =
      previousTopics.length > 0 &&
      previousTopics.length === todayTopics.size &&
      previousTopics.every(t => todayTopics.has(t));

    return NextResponse.json({ ...brief, youtube, log, repeatWarning });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
