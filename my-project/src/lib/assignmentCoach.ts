// The coach reads a teacher's assignment as you typed it and answers with a draft: what it
// understood, the notes as degrees, the keys, the split over the days to the lesson, and the
// small steps. Server-only. normalizeDraft (assignments.ts) checks everything it says.

import type Anthropic from '@anthropic-ai/sdk';
import { COACH_MODEL } from './coach/agent';
import { horn, player } from './player';
import { askClaude, CapReachedError } from './spend';
import { KEYS_PER_SESSION, MAX_BLOCK_MINUTES, MAX_STEPS, nextLesson, normalizeDraft, type AssignmentDraft } from './assignments';

/** The part of the SDK client used here (tests pass a fake). */
export type AssignmentClient = {
  beta: { messages: { create: (p: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage> } };
};
let testClient: AssignmentClient | null = null;
export function setAssignmentClient(c: AssignmentClient | null) {
  testClient = c;
}

const TOOL = {
  name: 'record_assignment',
  strict: true,
  description: "Record what the teacher's assignment asks the player to practise, and how to fit it into their sessions.",
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short name for the session cards, under 40 characters, e.g. "1 3 b5 6 b7".' },
      understood: {
        type: 'string',
        description: "One or two plain sentences: what you understood they're asked to do. Written pitch only.",
      },
      formula: {
        type: 'string',
        description: 'The notes as scale degrees from the root, space-separated, e.g. "1 3 b5 6 b7". Empty when the assignment is not a set of notes (an etude, a tune, a technique).',
      },
      shape: {
        type: 'string',
        enum: ['upDown', 'asWritten'],
        description: '"upDown": a set of notes (scale, chord tones), shown going up then back down. "asWritten": a line or lick whose order matters, shown exactly as given (repeats allowed; 9 for the 2nd an octave up; a leading minus for a note below the root, e.g. \"-6\" for the 6th under it).',
      },
      allKeys: { type: 'boolean', description: 'True when it should be played in all 12 keys.' },
      keys: {
        type: 'array',
        items: { type: 'string' },
        description: 'When not all 12: the written keys named, e.g. ["C", "F", "Bb"]. Empty when keys do not apply.',
      },
      split: {
        type: 'string',
        enum: ['spread', 'all'],
        description: `"spread": share the keys over the days until the lesson (a few keys a day). "all": keep going round the keys, ${KEYS_PER_SESSION} a session (only for short material).`,
      },
      minutesPerKey: { type: 'integer', description: 'Minutes for each key (or for the whole thing when keys do not apply).' },
      howTo: {
        type: 'array',
        items: { type: 'string' },
        description: `Up to ${MAX_STEPS} short steps for each key, in order, smallest first (e.g. "Slowly, quarter notes, say each degree", "Up and down in eighths", "Over the chord, improvise using only these notes").`,
      },
      due: { type: 'string', description: 'YYYY-MM-DD: when it should be ready. The next lesson unless the text says otherwise.' },
      question: { type: 'string', description: 'One short question if something is ambiguous (e.g. "all scales" could mean all 12 keys or all scale types). Empty if clear.' },
      questionOptions: {
        type: 'array',
        items: { type: 'string' },
        description: 'Two to four short answers to "question", under 40 characters each, shown as buttons. The first is the reading you took. No "other" option. Empty when there is no question.',
      },
    },
    required: ['title', 'understood', 'formula', 'shape', 'allKeys', 'keys', 'split', 'minutesPerKey', 'howTo', 'due', 'question', 'questionOptions'],
    additionalProperties: false,
  },
};

const system = (today: string) => `You read a jazz teacher's weekly assignment for ${player().name}, who plays ${horn().short} saxophone, and turn it into practice. Always answer by calling record_assignment, never in plain text.
- Today is ${today}. ${player().lessonDay === null ? `They have no fixed lesson: aim for ${nextLesson(today)}.` : `Their next lesson is ${nextLesson(today)}.`} Sessions are 30–35 minutes, about one a day; teacher's work gets at most ${MAX_BLOCK_MINUTES} minutes of a session.
- Keys are written (${horn().short}) pitch. Never concert pitch. Name keys as they are ("C"), without adding "written" or the saxophone.
- Work out what they're really asked to do. "In all scales" or "in all keys" for a set of degrees usually means the same degrees from all 12 roots; if it could mean something else, take the likely reading and ask in "question".
- Degrees: "flat 5" or "5b" is b5, "sharp 9" is #9, "7b" is b7. Keep their order. A sequence they list in a set order (e.g. "1 b3 5 b7 6 and b7 5 b3 1 6") is a line: shape asWritten, the whole line as one formula, and every note at or above the root: a last 6 after coming down is "6". Use "-6" only when they say it's below the root.
- Choose the split: spread keys over the days left for anything that needs real time per key; keep going round them (all) only when each key takes a minute or two.
- Whenever it can be written as notes, give the formula so they get notation in every key: a set of tones, or a line or lick as degrees in order.
- Break it into small steps that build up, so each key's time has a clear shape.
- Always answer with the record_assignment tool.`;

export async function interpretAssignment(raw: string, today: string): Promise<AssignmentDraft> {
  const said = raw.trim();
  if (!said) throw new Error('Type what your teacher assigned first.');
  // Opus 5.5 refuses a forced tool_choice (400), so the tool is offered with `auto` and the
  // prompt asks for it; `strict` keeps its input to the schema. `fallbacks` is newer than this
  // SDK's types: sent as is.
  const params = {
    model: COACH_MODEL,
    max_tokens: 8000,
    system: system(today),
    thinking: { type: 'adaptive' },
    output_config: { effort: 'low' },
    tools: [TOOL],
    tool_choice: { type: 'auto' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    messages: [
      {
        role: 'user',
        content: `The assignment, as ${player().name} typed it:\n\n${said.slice(0, 600)}\n\nAnswer by calling ${TOOL.name} once.`,
      },
    ],
  } as unknown as Anthropic.Beta.MessageCreateParamsNonStreaming;
  let res: Anthropic.Beta.BetaMessage;
  try {
    res = await askClaude('assignment', client => ((testClient ?? client) as AssignmentClient).beta.messages.create(params));
  } catch (err) {
    if (err instanceof CapReachedError) throw err;
    console.error('[assignmentCoach] request failed', err);
    throw new Error("The coach couldn't be reached. Try again in a moment.");
  }
  const use = res.content.find(b => b.type === 'tool_use' && b.name === TOOL.name);
  if (!use || use.type !== 'tool_use') {
    console.error('[assignmentCoach] no tool call', res.stop_reason);
    throw new Error("The coach didn't read it this time. Try again, or say it a little differently.");
  }
  return normalizeDraft((use.input ?? {}) as Record<string, unknown>, said, today);
}
