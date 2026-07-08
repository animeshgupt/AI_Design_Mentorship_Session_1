import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { fetchPracticeLog } from '@/lib/notion';
import { buildBriefPrompt } from '@/lib/prompt';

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
    const log = await fetchPracticeLog();

    if (!log.length) {
      return NextResponse.json(
        { error: 'No practice items found. Add some via the chat first.' },
        { status: 400 }
      );
    }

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
