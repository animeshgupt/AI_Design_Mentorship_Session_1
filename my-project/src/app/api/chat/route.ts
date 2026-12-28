import { shownTitle } from '@/lib/notation';
import { NextRequest } from 'next/server';
import type Anthropic from '@anthropic-ai/sdk';
import { askClaude, CapReachedError, streamClaude } from '@/lib/spend';
import type { PracticeLogEntry } from '@/lib/notion';
import { updateTopicFields } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { checkPlanChange, findByName } from '@/lib/planChange';
import { cleanOptions, endsWithQuestion } from '@/lib/answers';
import { goalsText, quizText, reviewText, type ChatGoal } from '@/lib/chatContext';
import { quizWeakSpots } from '@/lib/quizStore';
import { latestWeeklyReview } from '@/lib/coach/weeklyStore';
import { fetchGoals, updateGoal } from '@/lib/goals';
import { setGoal, GoalsNotMigratedError } from '@/lib/goalActions';
import { allTunes, normalizeTitle } from '@/lib/tunesStore';
import { getConcept, library } from '@/lib/library';
import { interpretAssignment } from '@/lib/assignmentCoach';
import { looksLikePracticeWork, type AssignmentDraft } from '@/lib/assignments';
import { parseDateKey, userDay } from '@/lib/dates';
import { horn } from '@/lib/player';
import { withPlayer } from '@/lib/playerServer';

const CHAT_MODEL = 'claude-haiku-4-5-20251001';

type Message = { role: 'user' | 'assistant'; content: string };

const tools: Anthropic.Tool[] = [
  {
    name: 'break_down_practice',
    description: 'The only way to add something to practise. Whenever the user wants to add anything (their own item or exercise, a teacher\'s assignment, degrees like "1 3 b5 6 b7", a pattern or scales in some keys): read it into a breakdown with notation in every key, the keys, how they spread over the days to the lesson, minutes and small steps. It is shown to the user as a card to check, change and save; nothing is saved until they tap Save. Pass their words as they said them.',
    input_schema: {
      type: 'object' as const,
      properties: {
        text: { type: 'string', description: 'What they need to practise, in their own words (add any detail from the conversation)' },
      },
      required: ['text'],
    },
  },
  {
    name: 'update_practice_topic',
    description: 'Update the notes or self-rating for an existing practice topic in the user\'s practice log. Use this when the user asks to update, change, or edit an existing topic.',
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

For "add" or the "new_topic" side of "swap", new_topic must be the exact name of an existing topic from the user's practice log (look it up — don't invent a topic that isn't already in their inventory; if it doesn't exist yet, offer to break it down with break_down_practice so they can add it first).`,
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
    description: `Set a goal: a TUNE the user wants to learn, or a SKILL (a Foundations concept such as major II–V–I or dorian), with an optional target date. Up to 3 goals are active at once; more wait in "Up next". Each session focuses on one active goal. Setting a goal also adds its practice item, so don't break it down separately. If it's already a goal, this updates its target date. Use this whenever the user says they want to learn/work toward a tune or a skill, or sets/changes a goal's date.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        tune: { type: 'string', description: 'Title of the tune, for a tune goal' },
        item: {
          type: 'string',
          description:
            'Topic of an EXISTING practice item to make into a goal (it becomes the goal\'s first item and keeps its history). Use instead of tune/skill when the user says "make <item> a goal".',
        },
        skill: { type: 'string', description: `Foundations concept id, for a skill goal. One of: ${library.concepts.filter(c => c.type !== 'interval').map(c => c.id).join(', ')}` },
        label: { type: 'string', description: 'Skill goals: the user\'s own wording, e.g. "II–V–Is in all 12 keys"' },
        target_date: { type: 'string', description: 'Optional target date, YYYY-MM-DD' },
      },
    },
  },
];

// The coach's question, given answers to tap. Asked for separately and forced: left to itself the
// chat model asks in plain text. The app adds "My own answer" after these.
const optionsTool: Anthropic.Tool = {
  name: 'offer_answers',
  description: "Give the answers the user is most likely to want to the question the coach just asked, as buttons to tap.",
  input_schema: {
    type: 'object' as const,
    properties: {
      options: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Two to four different answers in the user\'s voice, under 40 characters each, specific to the question (real keys, tempos, items). No "other" option: the app adds one. Empty when the message asks nothing that needs an answer.',
      },
    },
    required: ['options'],
  },
};

async function answersFor(messages: Message[], reply: string): Promise<string[]> {
  try {
    const res = await askClaude('chat', client => client.messages.create({
      model: CHAT_MODEL,
      max_tokens: 200,
      system: `You write the answer buttons under a jazz saxophone practice coach's question. The user plays ${horn().short}; keys are the ones they read.`,
      messages: [
        {
          role: 'user',
          content: `The conversation:\n${messages.slice(-6).map(m => `${m.role === 'user' ? 'User' : 'Coach'}: ${m.content}`).join('\n')}\nCoach: ${reply}\n\nGive the answers to the coach's last question.`,
        },
      ],
      tools: [optionsTool],
      tool_choice: { type: 'tool', name: optionsTool.name },
    }));
    const use = res.content.find(b => b.type === 'tool_use');
    return use?.type === 'tool_use' ? cleanOptions((use.input as { options?: unknown }).options) : [];
  } catch (err) {
    // The question still stands and can be answered by typing
    console.error('[chat] answer buttons failed', err);
    return [];
  }
}

// goalAsk: a practice item was just added; the chat asks whether it should be a goal too
type ToolOutcome = { result: string; draft?: AssignmentDraft; failed?: boolean; goalAsk?: { itemId: string; topic: string } };

async function executeTool(name: string, input: Record<string, any>, log: PracticeLogEntry[], today: string): Promise<ToolOutcome> {
  if (name === 'break_down_practice') {
    try {
      const draft = await interpretAssignment(String(input.text ?? ''), today);
      return {
        draft,
        result: `Shown as a card for the user to check and save (not saved yet): ${draft.understood}${draft.question ? ` Open question on the card: ${draft.question}` : ''} Say in one short line that it's below to check and save; don't repeat the details.`,
      };
    } catch (err) {
      console.error('[chat] break_down_practice failed', err);
      return { result: `Couldn't break it down: ${(err as Error).message}`, failed: true };
    }
  }
  return { result: await executeInventoryTool(name, input, log) };
}

async function executeInventoryTool(
  name: string,
  input: Record<string, any>,
  log: PracticeLogEntry[]
): Promise<string> {
  if (name === 'update_practice_topic') {
    const entry = findByName(String(input.topic_name ?? ''), log, shownTitle);
    if (!entry) {
      return `Couldn't find a topic named "${input.topic_name}" in your log. Check the name and try again.`;
    }
    await updateTopicFields(entry.id, {
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      ...(input.self_rating !== undefined ? { selfRating: input.self_rating } : {}),
    });
    return `Updated "${shownTitle(entry.topic)}" in your practice log.`;
  }

  if (name === 'propose_plan_change') {
    // Checked and shown in POST; the change is only ever applied client-side, on explicit accept.
    return 'Proposal shown to the user as a card. Do not describe it as already applied — just briefly say what you suggested.';
  }

  if (name === 'set_goal') {
    try {
      if (input.item) {
        const item = findByName(String(input.item), log, shownTitle);
        if (!item) return `No practice item called "${input.item}".`;
        const tune = item.tune || (item.forTune && !/^(skill|goal):/.test(item.forTune) ? item.forTune : '');
        const concept = tune ? undefined : item.concepts?.find(c => getConcept(c));
        const { goal, title } = await setGoal({
          tuneId: tune || undefined,
          conceptId: concept,
          label: tune ? undefined : input.label ?? shownTitle(item.topic),
          targetDate: input.target_date ?? null,
          fromItemId: item.id,
        });
        return `${title} is ${goal.status === 'active' ? 'now an active goal' : 'in Up next (3 goals are already active)'}, with "${shownTitle(item.topic)}" as its first practice item.`;
      }
      let tuneId: string | undefined;
      if (input.tune) {
        const wanted = normalizeTitle(String(input.tune));
        const tune = (await allTunes()).find(t => normalizeTitle(t.title) === wanted);
        if (!tune) return `"${input.tune}" isn't in the Tunes catalog. The user can add it from YouTube in Tunes, then set it as a goal there.`;
        tuneId = tune.id;
      } else if (!input.skill) {
        return 'Say which tune or skill the goal is for.';
      }
      // Already a goal: just change its date
      const { goals } = await fetchGoals();
      const existing = goals.find(g => g.status !== 'done' && (tuneId ? g.tuneId === tuneId : g.conceptId === input.skill));
      if (existing && input.target_date) {
        await updateGoal(existing.id, { targetDate: input.target_date });
        return `Updated the target date to ${input.target_date}.`;
      }
      const { goal, title } = await setGoal({ tuneId, conceptId: input.skill, label: input.label, targetDate: input.target_date ?? null });
      return `${title} is ${goal.status === 'active' ? 'now an active goal' : 'in Up next (3 goals are already active)'}${goal.targetDate ? `, target ${goal.targetDate}` : ''}. Its practice item is in the practice log.`;
    } catch (err) {
      if (err instanceof GoalsNotMigratedError) return 'Goals can\'t be saved until the user runs the goals update in Supabase (supabase/migrations/20261214_goals_simplify.sql).';
      return `Couldn't set the goal: ${(err as Error).message}`;
    }
  }

  return 'Unknown tool.';
}

export const POST = withPlayer(async (req: NextRequest) => {
  const {
    messages,
    log,
    plan,
    planTopics = [],
    onScreen,
    goals = [],
    reread,
    today: sentToday,
  }: {
    messages: Message[];
    log: PracticeLogEntry[];
    plan: string;
    planTopics?: string[]; // today's items by name, to check a plan change against
    onScreen?: string; // in a session: the card they're on
    goals?: ChatGoal[];
    reread?: string; // a breakdown to read again, with the answer to its question
    today?: string;
  } = await req.json();
  const today = parseDateKey(sentToday) ?? userDay(req).today;
  const encode = (obj: unknown) => new TextEncoder().encode(JSON.stringify(obj) + '\n');

  if (reread) {
    const { result, draft } = await executeTool('break_down_practice', { text: reread }, log, today);
    const line = draft ? { type: 'assignment', draft } : { type: 'text', text: `${result} Nothing was saved.` };
    return new Response(encode(line), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
  }

  // Extras the coach can do without: a failed read never stops the answer
  const quiet = <T,>(what: string, p: Promise<T>, fallback: T) =>
    p.catch(err => {
      console.error(`[chat] couldn't read ${what}`, err);
      return fallback;
    });
  const needTunes = goals.some(g => g.tuneId);
  const [weak, review, tunes] = await Promise.all([
    quiet('quiz weak spots', quizWeakSpots(), []),
    quiet('the weekly review', latestWeeklyReview(7), null),
    needTunes ? quiet('tunes', allTunes(), []) : [],
  ]);
  const goalTitle = (g: ChatGoal) =>
    tunes.find(t => t.id === g.tuneId)?.title || g.label || (g.conceptId && getConcept(g.conceptId)?.name) || g.tuneId || 'A goal';

  const logSummary = log
    .map(e => `- ${shownTitle(e.topic)}: ${e.timesPracticed}x practiced, ${e.totalMinutes} min total, last practiced ${e.lastPracticed || 'unknown'}, rated ${e.selfRating}/5${e.notes ? ` (note: ${e.notes})` : ''}`)
    .join('\n');

  const system = `You are a personal jazz saxophone practice coach. ${onScreen ? 'The user is in the middle of a practice session, horn in hand.' : 'The user is looking at the app, not in a session right now.'}
${onScreen ? `
On their screen now ("this", "it" and "here" mean this card unless they say otherwise):
${onScreen}
` : ''}
They play ${horn().short} saxophone (${horn().key}): their written C sounds ${horn().key}. Keys in item names are the ones they read and play (written for ${horn().short}): say them as they are. Name every key, chord and note in written pitch too, unless they ask for concert pitch or another instrument.

Their practice log (long-term inventory):
${logSummary}

Today's generated plan:
${plan}

Their goals:
${goalsText(goals, goalTitle) || 'None set.'}

Quiz weak spots:
${quizText(weak) || 'None.'}

Latest weekly review (shown above this chat outside a session):
${reviewText(review) || 'None this week.'}

Tools available:
- break_down_practice: the only way to add something to practise, their own or their teacher's (an item, an exercise, degrees, a pattern or scales in keys). Shows a breakdown card (notation per key, keys, steps, minutes) they check, mark as their own or their teacher's, and save. Nothing is added until they tap Save.
- update_practice_topic: change the notes or rating of an existing item — applies immediately.
- propose_plan_change: suggest a change to TODAY's plan only. This never applies automatically — it shows the user a card to accept or reject. Use this, not the inventory tools, when the user is talking about today's session specifically (swap an item, remove one, add one, change timing).
- set_goal: set a goal (a tune or a Foundations skill, optional target date) — applies immediately. Use it when the user wants to work toward a tune or skill.

Asking: only when you need the answer to help. One question at a time, short, as the last sentence. The app shows likely answers as buttons under it, so don't list the choices yourself.

For everything else: keep responses short and practical, in plain text without Markdown. No lectures.`;

  const readable = new ReadableStream({
    async start(controller) {
      let said = ''; // the reply's text since the last card
      let carded = false; // a card already asks for the answer
      const say = (text: string) => {
        said += text;
        controller.enqueue(encode({ type: 'text', text }));
      };
      const refused = new Map<string, string>(); // plan changes that can't be made, by tool call
      try {
        // Something to practise (degrees, a teacher's assignment): always the breakdown card. Left to
        // itself the chat model often just replied in text, so nothing was offered to save.
        const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content ?? '';
        const stream = streamClaude('chat', {
          model: CHAT_MODEL,
          max_tokens: 512,
          system,
          messages,
          tools,
          ...(looksLikePracticeWork(lastUser) ? { tool_choice: { type: 'tool' as const, name: 'break_down_practice' } } : {}),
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
              say(event.delta.text);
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
                // The card only offers what can be done, under the item's exact name
                const checked = checkPlanChange(proposal, planTopics.map(topic => ({ topic })), log, shownTitle);
                if ('error' in checked) refused.set(currentToolId, checked.error);
                else {
                  carded = true;
                  controller.enqueue(encode({ type: 'proposal', proposal: checked.proposal }));
                }
              }

              currentToolName = '';
            }
          } else if (event.type === 'message_delta') {
            stopReason = event.delta.stop_reason ?? '';
          }
        }

        if (stopReason === 'tool_use' && toolUses.length > 0) {
          const toolResults: Anthropic.ToolResultBlockParam[] = [];

          let failure = '';
          for (const tool of toolUses) {
            const cant = refused.get(tool.id);
            if (cant) {
              toolResults.push({ type: 'tool_result', tool_use_id: tool.id, is_error: true, content: `No card was shown: ${cant} Say so plainly, and say what they could do instead.` });
              continue;
            }
            const { result, draft, failed, goalAsk } = await executeTool(tool.name, tool.input, log, today);
            if (failed) failure = result;
            // A breakdown to check: shown as a card, saved only when the user taps Save
            if (draft || goalAsk) carded = true;
            if (draft) controller.enqueue(encode({ type: 'assignment', draft }));
            // A new practice item: today's plan picks it up, and a card asks if it's a goal too
            else if (goalAsk) controller.enqueue(encode({ type: 'item-added', ...goalAsk }));
            // Goals or practice items changed: the app reloads its shared copy so every view updates
            else if (tool.name !== 'propose_plan_change') controller.enqueue(encode({ type: 'changed' }));
            toolResults.push({
              type: 'tool_result',
              tool_use_id: tool.id,
              content: result,
            });
          }

          // A breakdown that failed is said plainly; the model would only try again in text
          if (failure) {
            controller.enqueue(encode({ type: 'text', text: `${failure} Nothing was saved.` }));
            controller.close();
            return;
          }

          said = '';
          const followUp = streamClaude('chat', {
            model: CHAT_MODEL,
            max_tokens: 256,
            system,
            messages: [
              ...messages,
              { role: 'assistant' as const, content: assistantContent },
              { role: 'user' as const, content: toolResults },
            ],
            tools,
            // This reply only talks: a tool call here would never run
            tool_choice: { type: 'none' },
          });

          for await (const event of followUp) {
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              say(event.delta.text);
            }
          }
        }

        if (!carded && endsWithQuestion(said)) {
          const options = await answersFor(messages, said);
          if (options.length) controller.enqueue(encode({ type: 'options', options }));
        }

        controller.close();
      } catch (err: any) {
        controller.enqueue(encode({ type: 'text', text: err instanceof CapReachedError ? err.message : `Error: ${err.message}` }));
        controller.close();
      }
    },
  });

  return new Response(readable, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' },
  });
});
