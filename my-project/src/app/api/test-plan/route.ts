import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { buildCoachPrompt } from '@/lib/prompt';
import type { PracticeLogEntry } from '@/lib/notion';

export async function POST(req: NextRequest) {
  const { log }: { log: PracticeLogEntry[] } = await req.json();

  if (!log?.length) {
    return NextResponse.json({ error: 'No log provided' }, { status: 400 });
  }

  const client = new Anthropic();
  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    messages: [{ role: 'user', content: buildCoachPrompt(log) }],
  });

  const plan = message.content[0].type === 'text' ? message.content[0].text : '';
  return NextResponse.json({ plan });
}
