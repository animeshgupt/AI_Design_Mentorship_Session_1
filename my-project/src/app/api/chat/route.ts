import { NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import type { PracticeLogEntry } from '@/lib/notion';

type Message = { role: 'user' | 'assistant'; content: string };

export async function POST(req: NextRequest) {
  const { messages, log, plan }: { messages: Message[]; log: PracticeLogEntry[]; plan: string } =
    await req.json();

  const client = new Anthropic();

  const logSummary = log
    .map(e => `- ${e.topic}: ${e.timesPracticed}x practiced, ${e.totalMinutes} min total, last practiced ${e.lastPracticed || 'unknown'}, rated ${e.selfRating}/5${e.notes ? ` (note: ${e.notes})` : ''}`)
    .join('\n');

  const system = `You are a personal jazz saxophone practice coach. The user is mid-session and talking to you in real time.

Their practice log:
${logSummary}

Today's generated plan:
${plan}

Help with:
- Questions about why something was prioritized
- Adjustments to the plan (skip an item, add time, swap focus)
- New practice items they want to add to the session
- Technique questions related to today's focus areas
- Encouragement or quick tips during practice

Keep responses short and practical. They're in the middle of practicing — no lectures.`;

  const stream = await client.messages.stream({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 512,
    system,
    messages,
  });

  const readable = new ReadableStream({
    async start(controller) {
      for await (const chunk of stream) {
        if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
          controller.enqueue(new TextEncoder().encode(chunk.delta.text));
        }
      }
      controller.close();
    },
  });

  return new Response(readable, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
