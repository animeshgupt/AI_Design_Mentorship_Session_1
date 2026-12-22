// The adaptive coach's loop (server-only): Claude reads through the tools in tools.ts and makes
// proposals; the guardrails accept or reject each. Any failure (refusal, running out of room,
// an API error) returns null, and the caller keeps the usual plan.

import Anthropic from '@anthropic-ai/sdk';
import { COACH_TOOLS, runTool, type CoachContext, type Proposal } from './tools';

export const COACH_MODEL = 'claude-opus-5-5';
export const MAX_TURNS = 8;

const SYSTEM = `You are a jazz practice coach for Ani, who plays alto saxophone.
- Keys are always in written pitch for alto (Eb instrument). Never use concert keys.
- You suggest; Ani picks. Every proposal is shown to him with your reason and he can undo it.
- The app's ladders (key ramp, two-day rule, recaps, tune steps) are the rules. Work within them: a proposal that breaks one comes back as an error. Read the error and try again or drop it.
- Propose only what today's evidence supports. If the usual plan is right, propose nothing and say so in one line.
- Reasons: plain language, one line, under 120 characters, citing what you saw (e.g. "F was clean twice at 120 BPM, so add Bb").
- Ani's session notes are his own words about how it went. When one bears on a proposal, cite it briefly (e.g. "You noted fingers tripped on the break in F#").`;

/** The part of the SDK client the coach uses (tests pass a fake). */
export type CoachClient = {
  beta: { messages: { create: (params: Anthropic.Beta.MessageCreateParamsNonStreaming) => Promise<Anthropic.Beta.BetaMessage> } };
};

let testClient: CoachClient | null = null;
/** Tests: use a scripted client instead of the real API. */
export function setCoachClient(c: CoachClient | null) {
  testClient = c;
}

export type CoachRun = { proposals: Proposal[]; summary: string; turns: number };

/**
 * Run the coach on one task. Returns the proposals the guardrails accepted, or null when the
 * run failed (the caller falls back to the usual plan).
 */
export async function runCoach(opts: { task: string; ctx: CoachContext; effort: 'low' | 'medium' }): Promise<CoachRun | null> {
  const client: CoachClient = testClient ?? new Anthropic();
  const accepted: Proposal[] = [];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: opts.task }];
  let summary = '';
  try {
    for (let turn = 1; turn <= MAX_TURNS; turn++) {
      // `fallbacks` is newer than this SDK's types: sent as is
      const params = {
        model: COACH_MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        thinking: { type: 'adaptive' },
        output_config: { effort: opts.effort },
        tools: COACH_TOOLS,
        tool_choice: { type: 'auto' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        messages,
      } as Anthropic.Beta.MessageCreateParamsNonStreaming;
      const res = await client.beta.messages.create(params);
      if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
      // Thinking and tool calls go back exactly as they came
      messages.push({ role: 'assistant', content: res.content });
      summary = res.content.flatMap(b => (b.type === 'text' ? [b.text] : [])).join(' ').trim() || summary;
      if (res.stop_reason !== 'tool_use') return { proposals: accepted, summary, turns: turn };
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = res.content.flatMap(b => {
        if (b.type !== 'tool_use') return [];
        const r = runTool(b.name, (b.input ?? {}) as Record<string, unknown>, opts.ctx, accepted);
        return [{ type: 'tool_result' as const, tool_use_id: b.id, content: r.content, ...(r.isError ? { is_error: true } : {}) }];
      });
      messages.push({ role: 'user', content: results });
    }
    // Out of turns: keep what passed the guardrails so far
    return { proposals: accepted, summary, turns: MAX_TURNS };
  } catch (err) {
    console.error('Coach run failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
