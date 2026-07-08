import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { fetchPracticeLog } from '@/lib/notion';
import { fetchPracticeItemStates } from '@/lib/practiceItems';
import { buildBriefPrompt } from '@/lib/prompt';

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

  const q = encodeURIComponent(`${topic} jazz saxophone`);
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

    const client = new Anthropic();
    const message = await client.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [{ role: 'user', content: buildBriefPrompt(log) }],
    });

    const raw = message.content[0].type === 'text' ? message.content[0].text : '';
    // Strip markdown code fences if Claude wraps the JSON
    const jsonStr = raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim();
    const brief = JSON.parse(jsonStr);

    brief.items = normalizeMinutes(brief.items);
    brief.totalMinutes = brief.items.reduce((s: number, i: any) => s + i.minutes, 0);

    const logById = Object.fromEntries(log.map(e => [e.id, e]));
    brief.items = brief.items.map((item: any) => ({
      ...item,
      sheetMusicUrl: logById[item.notionId]?.sheetMusicUrl ?? '',
    }));

    const youtube = brief.weakestTopic
      ? await fetchYouTubeLink(brief.weakestTopic)
      : null;

    return NextResponse.json({ ...brief, youtube, log });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
