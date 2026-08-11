import { NextRequest } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import type { PracticeLogEntry } from '@/lib/notion';
import { addPracticeTopic, updateTopicFields } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { fetchGoals, createGoal, updateGoal } from '@/lib/goals';

type Message = { role: 'user' | 'assistant'; content: string };

const tools: Anthropic.Tool[] = [
  {
    name: 'add_practice_topic',
    description: 'Add a new practice topic to the user\'s Notion practice log (their long-term inventory, not today\'s plan). Use this when the user asks to add a new topic, exercise, or item to their practice list in general.',
    input_schema: {
      type: 'object' as const,
      properties: {
        topic: { type: 'string', description: 'The name of the practice topic to add' },
        notes: { type: 'string', description: 'Optional notes about this topic (e.g. what to focus on, context)' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'update_practice_topic',
    description: 'Update the notes or self-rating for an existing practice topic in the user\'s Notion log. Use this when the user asks to update, change, or edit an existing topic.',
    input_schema: {
      type: 'object' as const,
      properties: {
        topic_name: { type: 'string', description: 'The name of the topic to update — must match an existing topic in the log' },
        notes: { type: 'string', description: 'New notes to set for this topic' },
        self_rating: { type: 'number', description: 'New self-rating between 1 and 5' },
      },
      required: ['topic_name'],
    },
  },
  {
    name: 'propose_plan_change',
    description: `Propose a change to TODAY'S already-generated session plan — not the long-term inventory. Use this whenever the user asks to add, remove, swap, or re-time an item in today's plan.

This does NOT apply the change. It only shows the user a card to accept or reject. Your follow-up reply must not open with "Done", "I've added/removed/swapped it", or any other phrasing implying it already happened — open with something like "I've suggested..." or "Suggested that above —" and point them to the card to approve it.

For "add" or the "new_topic" side of "swap", new_topic must be the exact name of an existing topic from the user's practice log (look it up — don't invent a topic that isn't already in their inventory; if it doesn't exist yet, tell the user to add it to their inventory first via add_practice_topic).`,
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['add', 'remove', 'adjust_minutes', 'swap'],
          description: 'add: insert new_topic. remove: drop target_topic. adjust_minutes: change target_topic\'s time. swap: replace target_topic with new_topic.',
        },
        target_topic: { type: 'string', description: 'Existing item in today\'s plan being removed, adjusted, or swapped out' },
        new_topic: { type: 'string', description: 'Topic being added or swapped in — must already exist in the user\'s inventory' },
        minutes: { type: 'number', description: 'Minutes to allocate (for add, swap-in, or adjust_minutes)' },
        reason: { type: 'string', description: 'One short sentence explaining why' },
      },
      required: ['action', 'reason'],
    },
  },
  {
    name: 'set_goal',
    description: `Create or update a practice goal — a group of EXISTING practice topics from the user's inventory with an optional finish date they can push later. Goals have no name; they're identified by their topics. Use this when the user asks to set, create, or update a goal or a finish date for one or more topics.

Topics must already exist in the user's practice log — look them up, don't invent one. If a topic the user wants isn't in the log yet, tell them to add it via add_practice_topic first, then set the goal.

If a goal already exists covering exactly this set of topics, this updates its finish date rather than creating a duplicate.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        topics: {
          type: 'array',
          items: { type: 'string' },
          description: 'Topic names from the existing practice log to group under this goal',
        },
        target_date: { type: 'string', description: 'Optional finish date, YYYY-MM-DD' },
      },
      required: ['topics'],
    },
  },
];

async function executeTool(
  name: string,
  input: Record<string, any>,
  log: PracticeLogEntry[]
): Promise<string> {
  if (name === 'add_practice_topic') {
    await addPracticeTopic(input.topic, input.notes ?? '');
    return `Added "${input.topic}" to your Notion practice log.`;
  }

  if (name === 'update_practice_topic') {
    const entry = log.find(
      e => e.topic.toLowerCase() === String(input.topic_name).toLowerCase()
    );
    if (!entry) {
      return `Couldn't find a topic named "${input.topic_name}" in your log. Check the name and try again.`;
    }
    await updateTopicFields(entry.id, {
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.self_rating !== undefined ? { selfRating: input.self_rating } : {}),
    });
    return `Updated "${entry.topic}" in your Notion log.`;
  }

  if (name === 'propose_plan_change') {
    // Intentionally a no-op — the change is only ever applied client-side, on explicit accept.
    return 'Proposal shown to the user as a card. Do not describe it as already applied — just briefly say what you suggested.';
  }

  if (name === 'set_goal') {
    const requested: string[] = input.topics ?? [];
    const matchedIds: string[] = [];
    const unmatched: string[] = [];
    for (const topicName of requested) {
      const entry = log.find(e => e.topic.toLowerCase() === String(topicName).toLowerCase());
      if (entry) matchedIds.push(entry.id);
      else unmatched.push(topicName);
    }

    if (!matchedIds.length) {
      return `None of those topics exist in the practice log yet: ${unmatched.join(', ')}. Add them via add_practice_topic first, then set the goal.`;
    }

    const { configured, goals } = await fetchGoals();
    if (!configured) {
      return 'The goals table isn\'t set up yet in Supabase — tell the user to run the goals migration first.';
    }

    const matchedSet = new Set(matchedIds);
    const existing = goals.find(
      g => g.topicIds.length === matchedSet.size && g.topicIds.every(id => matchedSet.has(id))
    );
    if (existing) {
      await updateGoal(existing.id, input.target_date ? { targetDate: input.target_date } : {});
    } else {
      await createGoal(matchedIds, input.target_date ?? null);
    }

    const note = unmatched.length ? ` (couldn't find: ${unmatched.join(', ')} — add those first if you want them included)` : '';
    const topicNames = matchedIds.map(id => log.find(e => e.id === id)!.topic).join(', ');
    return `${existing ? 'Updated finish date for' : 'Created'} goal covering: ${topicNames}${note}.`;
  }

  return 'Unknown tool.';
}

export async function POST(req: NextRequest) {
  const { messages, log, plan }: { messages: Message[]; log: PracticeLogEntry[]; plan: string } =
    await req.json();

  const client = new Anthropic();

  const logSummary = log
    .map(e => `- ${e.topic}: ${e.timesPracticed}x practiced, ${e.totalMinutes} min total, last practiced ${e.lastPracticed || 'unknown'}, rated ${e.selfRating}/5${e.notes ? ` (note: ${e.notes})` : ''}`)
    .join('\n');

  const system = `You are a personal jazz saxophone practice coach. The user is mid-session and talking to you in real time.

Their practice log (long-term inventory):
${logSummary}

Today's generated plan:
${plan}

Tools available:
- add_practice_topic / update_practice_topic: mutate the long-term Notion inventory directly — these apply immediately.
- propose_plan_change: suggest a change to TODAY's plan only. This never applies automatically — it shows the user a card to accept or reject. Use this, not the inventory tools, when the user is talking about today's session specifically (swap an item, remove one, add one, change timing).
- set_goal: create or update a practice goal (a group of existing topics with an optional finish date, no name) — applies immediately, like the inventory tools. Topics must already exist in the log.

For everything else: keep responses short and practical. They're in the middle of practicing — no lectures.`;

  const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj) + '\n');

  const readable = new ReadableStream({
    async start(controller) {
      try {
        const stream = client.messages.stream({
          model: 'claude-haiku-4-5-20251001',
          max_tokens: 512,
          system,
          messages,
          tools,
        });

        let stopReason = '';
        let currentToolName = '';
        let currentToolId = '';
        let currentToolJson = '';
        const toolUses: Array<{ id: string; name: string; input: Record<string, any> }> = [];
        const assistantContent: Array<Anthropic.TextBlockParam | Anthropic.ToolUseBlockParam> = [];

        for await (const event of stream) {
          if (event.type === 'content_block_start') {
            if (event.content_block.type === 'text') {
              assistantContent.push({ type: 'text' as const, text: '' });
            } else if (event.content_block.type === 'tool_use') {
              currentToolId = event.content_block.id;
              currentToolName = event.content_block.name;
              currentToolJson = '';
              assistantContent.push({
                type: 'tool_use',
                id: currentToolId,
                name: currentToolName,
                input: {},
              });
            }
          } else if (event.type === 'content_block_delta') {
            if (event.delta.type === 'text_delta') {
              const last = assistantContent[assistantContent.length - 1];
              if (last?.type === 'text') (last as any).text += event.delta.text;
              controller.enqueue(encode({ type: 'text', text: event.delta.text }));
            } else if (event.delta.type === 'input_json_delta') {
              currentToolJson += event.delta.partial_json;
            }
          } else if (event.type === 'content_block_stop') {
            if (currentToolName) {
              const input = JSON.parse(currentToolJson || '{}');
              toolUses.push({ id: currentToolId, name: currentToolName, input });
              const last = assistantContent[assistantContent.length - 1];
              if (last?.type === 'tool_use') (last as any).input = input;

              if (currentToolName === 'propose_plan_change') {
                const proposal: PlanProposal = {
                  id: currentToolId,
                  action: input.action,
                  targetTopic: input.target_topic,
                  newTopic: input.new_topic,
                  minutes: input.minutes,
                  reason: input.reason,
                };
                controller.enqueue(encode({ type: 'proposal', proposal }));
              }

              currentToolName = '';
            }
          } else if (event.type === 'message_delta') {
            stopReason = event.delta.stop_reason ?? '';
          }
        }

        if (stopReason === 'tool_use' && toolUses.length > 0) {
          const toolResults: Anthropic.ToolResultBlockParam[] = [];

          for (const tool of toolUses) {
            const result = await executeTool(tool.name, tool.input, log);
            toolResults.push({
              type: 'tool_result',
              tool_use_id: tool.id,
              content: result,
            });
          }

          const followUp = client.messages.stream({
            model: 'claude-haiku-4-5-20251001',
            max_tokens: 256,
            system,
            messages: [
              ...messages,
              { role: 'assistant' as const, content: assistantContent },
              { role: 'user' as const, content: toolResults },
            ],
            tools,
          });

          for await (const event of followUp) {
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              controller.enqueue(encode({ type: 'text', text: event.delta.text }));
            }
          }
        }

        controller.close();
      } catch (err: any) {
        controller.enqueue(encode({ type: 'text', text: `Error: ${err.message}` }));
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
  });
}
