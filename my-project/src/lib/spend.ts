// Server-only: every call to Claude goes through askClaude(), which adds up what each person's
// coach costs and stops at the monthly cap. The app's owner pays the bill and isn't capped.
//
// The cost is worked out from the token counts Claude returns, at Anthropic's list prices.

import Anthropic from '@anthropic-ai/sdk';
import { after } from 'next/server';
import { localDateKey } from './dates';
import { player } from './player';
import { supabase } from './supabase';

export const MONTHLY_CAP_USD = 10;
/** Kept free under the cap, so the call that reaches it doesn't go past it. */
const HEADROOM_USD = 0.15;

// Dollars per million tokens
const PRICES: [model: RegExp, input: number, output: number][] = [
  [/haiku-4-5/, 1, 5],
  [/haiku-5-5/, 0.5, 2.5],
  [/sonnet-5/, 2, 10],
  [/opus-5-[56]/, 4, 20],
  [/opus-(4-8|5$)/, 5, 25],
];
const UNKNOWN = [10, 50]; // a model not listed counts as the dearest

type Answer = {
  model: string;
  usage: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null };
};

export function costOf({ model, usage }: Answer): number {
  const [input, output] = PRICES.find(([m]) => m.test(model))?.slice(1) ?? UNKNOWN;
  const inputTokens = usage.input_tokens + 1.25 * (usage.cache_creation_input_tokens ?? 0) + 0.1 * (usage.cache_read_input_tokens ?? 0);
  return (inputTokens * (input as number) + usage.output_tokens * (output as number)) / 1_000_000;
}

/** Midnight on the 1st where the player is, as a moment in time, and the next month's 1st by name. */
export function monthOf(now: Date, timeZone?: string | null): { since: string; nextLabel: string } {
  const [y, m] = localDateKey(now, timeZone ?? 'UTC').split('-').map(Number);
  const first = Date.UTC(y, m - 1, 1);
  // Midnight there is up to 14 hours either side of midnight UTC
  let since = first - 14 * 3_600_000;
  while (localDateKey(new Date(since), timeZone ?? 'UTC') < `${y}-${String(m).padStart(2, '0')}-01`) since += 900_000;
  return { since: new Date(since).toISOString(), nextLabel: new Date(Date.UTC(y, m, 1)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) };
}

/** The person has used this month's coach. `message` can be shown as it is. */
export class CapReachedError extends Error {
  constructor(back: string) {
    super(`You've used this month's coach. It's back on ${back}. Everything else still works.`);
    this.name = 'CapReachedError';
  }
}

async function checkCap(): Promise<void> {
  const p = player();
  if (p.isOwner) return;
  const { since, nextLabel } = monthOf(new Date(), p.timeZone);
  let spent = 0;
  // Supabase returns at most 1000 rows at a time
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('coach_usage').select('cost_usd').gte('created_at', since).order('created_at').range(from, from + 999);
    // Without the total there's no cap, so no call
    if (error) throw new Error(`Couldn't check the coach's budget: ${error.message}`);
    spent += (data ?? []).reduce((sum, r) => sum + Number(r.cost_usd), 0);
    if ((data ?? []).length < 1000) break;
  }
  if (spent + HEADROOM_USD > MONTHLY_CAP_USD) throw new CapReachedError(nextLabel);
}

async function record(purpose: string, answer: Answer): Promise<void> {
  if (!answer.usage) return; // a scripted answer in a test
  const { error } = await supabase.from('coach_usage').insert({
    purpose,
    model: answer.model,
    input_tokens: answer.usage.input_tokens,
    output_tokens: answer.usage.output_tokens,
    cost_usd: costOf(answer),
  });
  if (error) console.error("Saving the coach's cost failed:", error.message);
}

/** Ask Claude for something. Throws CapReachedError, before asking, at the cap. */
export async function askClaude<T extends Answer>(purpose: string, ask: (client: Anthropic) => Promise<T>): Promise<T> {
  const work = (async () => {
    await checkCap();
    const answer = await ask(new Anthropic());
    await record(purpose, answer);
    return answer;
  })();
  // A caller may stop waiting (the plan has a time limit) and answer without it. It still cost
  // something, so the server stays up until that's saved
  try {
    after(work.catch(() => {}));
  } catch {
    // Not inside a request (tests)
  }
  return work;
}

/** The same for an answer shown as it's written: the events, one by one. */
export async function* streamClaude(purpose: string, params: Anthropic.MessageStreamParams): AsyncGenerator<Anthropic.MessageStreamEvent> {
  await checkCap();
  const stream = new Anthropic().messages.stream(params);
  yield* stream;
  await record(purpose, await stream.finalMessage());
}
