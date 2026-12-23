import { NextRequest, NextResponse } from 'next/server';
import { askClaude } from '@/lib/spend';
import { buildCoachPrompt } from '@/lib/prompt';
import type { PracticeLogEntry } from '@/lib/notion';
import { withPlayer } from '@/lib/playerServer';

export const POST = withPlayer(async (req: NextRequest) => {
  const { log }: { log: PracticeLogEntry[] } = await req.json();

  if (!log?.length) {
    return NextResponse.json({ error: 'No log provided' }, { status: 400 });
  }

  const message = await askClaude('test-plan', client => client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1024,
    messages: [{ role: 'user', content: buildCoachPrompt(log) }],
  }));

  const plan = message.content[0].type === 'text' ? message.content[0].text : '';
  return NextResponse.json({ plan });
});
