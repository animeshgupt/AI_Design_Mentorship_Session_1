// The Coach chat: plan changes that can be made (or say why not), what the coach is told, the
// answer buttons, and the conversation it's reminded of. Claude's stream is faked here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { globalFetch, resetAll, rows, signIn } from './fakes';
import { cleanOptions, endsWithQuestion } from '@/lib/answers';
import { normalizeDraft } from '@/lib/assignments';
import { cardText } from '@/lib/chatContext';
import { chatHistory, CUT_OFF, restore, type ChatMessage } from '@/lib/chatStore';
import { applyPlanChange, findByName } from '@/lib/planChange';
import type { PlanProposal } from '@/lib/planProposal';
import { POST } from '@/app/api/chat/route';

const line = (id: string, topic: string, minutes = 5) => ({ notionId: id, topic, minutes, why: 'w', isTechnique: false });
const plan = [line('a', 'Long tones'), line('b', 'E aeolian scale – Autumn Leaves', 4), line('c', 'Autumn Leaves', 10)];
const items = [{ id: 'a', topic: 'Long tones' }, { id: 'd', topic: 'Blues licks in F' }, { id: 'e', topic: 'Dorian in B♭' }];
const change = (p: Partial<PlanProposal>) => applyPlanChange(plan, items, { id: 'p', action: 'remove', reason: 'r', ...p });
const topics = (r: ReturnType<typeof change>) => ('items' in r ? r.items.map(i => i.topic) : r.error);

test('CH1 · names match the way the coach writes them, but never guess between two', () => {
  assert.equal(findByName('autumn leaves', plan)?.notionId, 'c');
  assert.equal(findByName('e aeolian scale - autumn leaves', plan)?.notionId, 'b');
  assert.equal(findByName('Blues licks', items)?.id, 'd');
  assert.equal(findByName('Dorian in Bb', items)?.id, 'e');
  assert.equal(findByName('Autumn', plan), null);
  assert.equal(findByName('', plan), null);
});

test('CH2 · a change is made, or says why it was not', () => {
  assert.deepEqual(topics(change({ targetTopic: 'long tones' })), ['E aeolian scale – Autumn Leaves', 'Autumn Leaves']);
  assert.deepEqual(topics(change({ action: 'add', newTopic: 'blues licks' })), [...plan.map(i => i.topic), 'Blues licks in F']);
  const swapped = change({ action: 'swap', targetTopic: 'Autumn Leaves', newTopic: 'Blues licks in F' });
  assert.ok('items' in swapped);
  assert.deepEqual([swapped.items[2].notionId, swapped.items[2].minutes], ['d', 10]);
  assert.match(String(topics(change({ targetTopic: 'Giant Steps' }))), /Couldn't find "Giant Steps" in today's plan/);
  assert.match(String(topics(change({ action: 'add', newTopic: 'Giant Steps' }))), /in your practice items/);
  assert.match(String(topics(change({ action: 'add', newTopic: 'Long tones' }))), /already in today's plan/);
  assert.match(String(topics(change({ action: 'adjust_minutes', targetTopic: 'Long tones' }))), /No new time/);
  const only = applyPlanChange([plan[0]], items, { id: 'p', action: 'remove', targetTopic: 'Long tones', reason: 'r' });
  assert.ok('error' in only);
});

test('CH3 · buttons: only for a question, 2 to 4 different answers, no "other" of their own', () => {
  assert.ok(endsWithQuestion('Nice work.\nWhich key felt hardest?'));
  assert.ok(endsWithQuestion('Too fast? Tell me the tempo.'));
  assert.ok(!endsWithQuestion('Why so fast?\nSlow down to 60 and stay there.'));
  assert.deepEqual(cleanOptions(['Slower', 'slower', 'Other', 'Swap it.']), ['Slower', 'Swap it']);
  assert.deepEqual(cleanOptions(['Only one']), []);
  assert.equal(cleanOptions(['a', 'b', 'c', 'd', 'e']).length, 4);
  const draft = (questionOptions: unknown) =>
    normalizeDraft({ title: 't', understood: 'u', formula: '1 3 5', allKeys: true, question: 'All 12 keys?', questionOptions }, '1 3 5', '2026-12-22');
  assert.deepEqual(draft(['All 12 keys', 'Every scale']).questionOptions, ['All 12 keys', 'Every scale']);
  // Without the reading it took as the first answer, there's nothing safe to keep the card on
  assert.deepEqual(draft(['x'.repeat(90), 'Every scale', 'Major only']).questionOptions, []);
});

test('CH4 · history: turns alternate, start with you, and say what came of each card', () => {
  const m = (role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: content, role, content, ...extra });
  const proposal: PlanProposal = { id: 'p', action: 'remove', targetTopic: 'Long tones', reason: 'r' };
  const h = chatHistory([
    m('assistant', 'Hi'),
    m('user', 'Drop the long tones'),
    m('assistant', '', { proposal, proposalStatus: 'accepted' }),
    m('assistant', 'Suggested above.'),
    m('user', 'Thanks'),
  ]);
  assert.deepEqual(h.map(t => t.role), ['user', 'assistant', 'user']);
  assert.match(h[1].content, /remove "Long tones"; they accepted it/);
  assert.equal(restore([m('user', 'Hello?'), m('assistant', '')]).at(-1)?.content, CUT_OFF);
});

test('CH5 · the card on screen, with its written key', () => {
  const text = cardText(
    { topic: '1 b3 5', minutes: 12, why: 'From your teacher.', assignment: { id: 'x', formula: '1 b3 5', shape: 'upDown', howTo: ['Slowly'] } },
    { index: 2, of: 6, seconds: 130, concertKey: 'Eb' }
  );
  assert.match(text, /Item 3 of 6: "1 b3 5", 12 min planned, 2 min in/);
  assert.match(text, /Key on screen: C\b.* \(written for alto\)/);
});

// ─── The route, with Claude's stream faked ────────────────────────────────────

type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };
let streams: Block[][] = [];
let options: string[] | null = null;
let requests: { system: string; stream?: boolean; messages: { content: unknown }[] }[] = [];

function sse(blocks: Block[]): Response {
  const events: Record<string, unknown>[] = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ];
  blocks.forEach((b, index) => {
    if (b.type === 'text') {
      events.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } });
    } else {
      events.push(
        { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } },
        { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }
      );
    }
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: blocks.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' });
  return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}

// Set up per call, not in a hook: every test file shares one process, so hooks reach them all
const fakeClaude = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith('https://api.anthropic.com/')) return globalFetch(input, init);
  const body = JSON.parse(String(init?.body));
  requests.push(body);
  if (body.stream) return sse(streams.shift() ?? [{ type: 'text', text: 'Ok.' }]);
  if (!options) return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } }, { status: 400 });
  return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'tool_use', id: 't', name: 'offer_answers', input: { options } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } });
}) as typeof fetch;

async function chat(body: object) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = fakeClaude;
  try {
    const res = await POST(
      new NextRequest('http://app.test/api/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], log: [], plan: '1. Long tones', planTopics: ['Long tones', 'Autumn Leaves'], today: '2026-12-22', ...body }) })
    );
    return (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('CH6 · the coach is told the card on screen, goals, quiz misses and the weekly review', async () => {
  resetAll();
  rows('weekly_reviews').push({ id: 'w', created_at: new Date().toISOString(), source: 'auto', summary: 'Strong week.', proposals: [{ label: 'Slow down', reason: 'Rushed' }] });
  await chat({ onScreen: 'Item 2 of 6: "Autumn Leaves"', goals: [{ kind: 'tune', tuneId: 'autumn-leaves', label: '', status: 'active', stepsDone: 0, stepsTotal: 21 }] });
  const { system } = requests[0];
  assert.match(system, /On their screen now[\s\S]*Item 2 of 6/);
  assert.match(system, /- Autumn Leaves: active; 0 of 21 steps done/);
  assert.match(system, /Strong week\.\n- Suggested: Slow down/);
  assert.match(system, /Quiz weak spots:\nNone\./);
});

test('CH7 · a question gets answers to tap; a statement, a card or a failed request gets none', async () => {
  resetAll();
  options = ['Slower', 'Skip it'];
  streams = [[{ type: 'text', text: 'What should we change?' }]];
  assert.deepEqual((await chat({})).at(-1), { type: 'options', options });
  streams = [[{ type: 'text', text: 'Keep going.' }]];
  assert.ok(!(await chat({})).some(e => e.type === 'options'));
  options = null;
  streams = [[{ type: 'text', text: 'What should we change?' }]];
  const failed = await chat({});
  assert.deepEqual(failed.map(e => e.type), ['text']);
});

test("CH8 · a plan change shows a card with the exact name; one that can't be made shows none and tells the coach", async () => {
  resetAll();
  const propose = (target: string): Block => ({ type: 'tool_use', id: 't1', name: 'propose_plan_change', input: { action: 'remove', target_topic: target, reason: 'r' } });
  streams = [[propose('long tones')], [{ type: 'text', text: 'Suggested above. Sound good?' }]];
  options = ['Yes', 'No'];
  const ok = await chat({});
  assert.equal(ok.find(e => e.type === 'proposal').proposal.targetTopic, 'Long tones');
  assert.ok(!ok.some(e => e.type === 'options')); // the card already asks
  streams = [[propose('Giant Steps')], [{ type: 'text', text: "That isn't in today's plan." }]];
  requests = [];
  const no = await chat({});
  assert.ok(!no.some(e => e.type === 'proposal'));
  assert.match(JSON.stringify(requests[1].messages.at(-1)), /No card was shown: Couldn't find/);
});

test('CH9 · the coach knows items by the titles the player sees, and its changes find the right item', async () => {
  resetAll();
  requests = [];
  const stored = 'G minor II–V–I – Autumn Leaves';
  const seen = 'E minor II–V–I – Autumn Leaves'; // on alto
  const log = [{ id: 'i1', topic: stored, timesPracticed: 0, totalMinutes: 0, lastPracticed: '', selfRating: 0, notes: '' }];
  streams = [[{ type: 'tool_use', id: 't1', name: 'propose_plan_change', input: { action: 'remove', target_topic: seen, reason: 'r' } }], [{ type: 'text', text: 'Suggested above.' }]];
  const events = await chat({ log, planTopics: ['Long tones', stored] });
  assert.match(requests[0].system, /- E minor II–V–I – Autumn Leaves: 0x/);
  assert.doesNotMatch(requests[0].system, /G minor/);
  assert.equal(events.find(e => e.type === 'proposal').proposal.targetTopic, stored);
  const card = cardText({ topic: stored, minutes: 6, why: 'The home key.' }, { index: 0, of: 2, seconds: 0 });
  assert.match(card, /"E minor II–V–I – Autumn Leaves"/);
  assert.doesNotMatch(card, /G minor/);
  // Its card in the chat history, too
  const [, said] = chatHistory([
    { id: '1', role: 'user', content: 'Hi' },
    { id: '2', role: 'assistant', content: '', proposal: { id: 'p', action: 'remove', targetTopic: stored, reason: 'r' } },
  ] as Parameters<typeof chatHistory>[0]);
  assert.match(said.content, /E minor II/);
});

test('CH11 · the coach knows which saxophone you play', async () => {
  for (const [instrument, says] of [['alto', /They play alto saxophone \(Eb\): their written C sounds Eb\./], ['tenor', /They play tenor saxophone \(Bb\): their written C sounds Bb\./]] as const) {
    resetAll();
    signIn({ instrument });
    requests = [];
    await chat({});
    assert.match(requests[0].system, says);
  }
});
