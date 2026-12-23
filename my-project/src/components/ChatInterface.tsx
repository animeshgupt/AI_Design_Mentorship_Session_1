'use client';

import { useState, useRef, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowUp, Music, User, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import AnswerButtons from '@/components/AnswerButtons';
import type { AssignmentDraft } from '@/lib/assignments';
import { chatHistory, chatStore, EMPTY_CHAT, newId, type ChatMessage, type GoalAnswer, type ProposalStatus } from '@/lib/chatStore';
import { usePracticeData } from '@/components/PracticeData';
import { DraftCard } from '@/components/TeacherWork';
import { localDateKey } from '@/lib/dates';
import { shownTitle } from '@/lib/notation';

/** After a practice item is added: it's in the next plan; should it also be a goal? */
function GoalAskCard({ itemId, topic, answer, onAnswer }: { itemId: string; topic: string; answer?: GoalAnswer; onAnswer: (a: GoalAnswer) => void }) {
  const { goalAction } = usePracticeData();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function makeGoal() {
    setSaving(true);
    setError('');
    try {
      await goalAction('POST', { fromItemId: itemId });
      onAnswer('goal');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="max-w-[85%] min-w-0 rounded-2xl wrap-anywhere rounded-bl-md border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">&ldquo;{shownTitle(topic)}&rdquo; is in your next plan. Make it a goal too?</p>
      {answer === 'goal' ? (
        <p className="mt-2 text-xs font-medium text-primary">Set as a goal. See Goals for its slot.</p>
      ) : answer === 'no' ? (
        <p className="mt-2 text-xs text-muted-foreground">Kept as a practice item.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={makeGoal} disabled={saving}>
            <Check />
            Make it a goal
          </Button>
          <Button size="sm" variant="outline" onClick={() => onAnswer('no')} disabled={saving}>
            Just a practice item
          </Button>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  );
}

function Avatar({ role }: { role: 'user' | 'assistant' }) {
  return (
    <span
      className={`flex size-6 shrink-0 items-center justify-center rounded-full ${
        role === 'user' ? 'bg-foreground text-background' : 'bg-primary text-primary-foreground'
      }`}
    >
      {role === 'user' ? <User className="size-3.5" /> : <Music className="size-3.5" />}
    </span>
  );
}

function TypingDots() {
  return (
    <span className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-muted px-3 py-2.5">
      {[0, 1, 2].map(i => (
        <span
          key={i}
          className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60"
          style={{ animationDelay: `${i * 120}ms`, animationDuration: '900ms' }}
        />
      ))}
    </span>
  );
}

function proposalSummary(p: PlanProposal): string {
  switch (p.action) {
    case 'add':
      return `Add "${shownTitle(p.newTopic ?? '')}"${p.minutes ? ` (${p.minutes} min)` : ''} to today's plan`;
    case 'remove':
      return `Remove "${shownTitle(p.targetTopic ?? '')}" from today's plan`;
    case 'adjust_minutes':
      return `Change "${shownTitle(p.targetTopic ?? '')}" to ${p.minutes} min`;
    case 'swap':
      return `Swap "${shownTitle(p.targetTopic ?? '')}" for "${shownTitle(p.newTopic ?? '')}"${p.minutes ? ` (${p.minutes} min)` : ''}`;
    default:
      return 'Proposed change';
  }
}

function ProposalCard({
  proposal,
  status,
  error,
  onAccept,
  onReject,
}: {
  proposal: PlanProposal;
  status: ProposalStatus;
  error?: string;
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <div className="max-w-[85%] min-w-0 rounded-2xl wrap-anywhere rounded-bl-md border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">{proposalSummary(proposal)}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{proposal.reason}</p>
      {status === 'pending' ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" onClick={onAccept}>
            <Check />
            Accept
          </Button>
          <Button size="sm" variant="outline" onClick={onReject}>
            <X />
            Reject
          </Button>
        </div>
      ) : status === 'failed' ? (
        <p className="mt-2 text-xs font-medium text-destructive">Not changed. {error}</p>
      ) : (
        <p className={`mt-2 text-xs font-medium ${status === 'accepted' ? 'text-primary' : 'text-muted-foreground'}`}>
          {status === 'accepted' ? 'Applied to today\'s plan' : 'Dismissed'}
        </p>
      )}
    </div>
  );
}

type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'options'; options: string[] }
  | { type: 'changed' }
  | { type: 'item-added'; itemId: string; topic: string }
  | { type: 'assignment'; draft: AssignmentDraft }
  | { type: 'proposal'; proposal: PlanProposal };

export default function ChatInterface({
  log,
  plan,
  planTopics = [],
  onScreen,
  onApplyProposal,
  intro,
}: {
  log: PracticeLogEntry[];
  plan: string;
  /** Today's items by name, so the coach only suggests changes that can be made. */
  planTopics?: string[];
  /** In a session: the card you're on, in words. */
  onScreen?: string;
  /** Makes the change; returns why when it can't. */
  onApplyProposal?: (proposal: PlanProposal) => string | null;
  /** Shown above the first message, and scrolls with them. */
  intro?: ReactNode;
}) {
  const { goals, log: library, refresh: refreshPractice, planChanged } = usePracticeData(); // chat can change goals and practice items
  const { messages, busy } = useSyncExternalStore(chatStore.subscribe, chatStore.get, () => EMPTY_CHAT);
  const streaming = busy !== '';
  const thinking = busy === 'thinking';
  const [input, setInput] = useState('');
  // "My own answer" was tapped: the next message answers this breakdown card (or just the question)
  const [answering, setAnswering] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const landed = useRef(false);

  useEffect(() => chatStore.open(), []);

  // The box is one line tall and grows with what you type
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (input) el.style.height = `${el.scrollHeight}px`;
  }, [input]);

  // Follow the conversation to its newest message, or to the top of a breakdown card (it's tall, and
  // its question comes first). A conversation brought back opens there without the ride
  const count = messages.length;
  const newest = messages.at(-1);
  const newestText = newest?.content;
  const newestOptions = newest?.options;
  const newCard = messages.slice(messages.findLastIndex(m => m.role === 'user') + 1).find(m => m.card && !m.card.saved)?.id;
  useEffect(() => {
    if (!count) return;
    const behavior = landed.current ? 'smooth' : 'instant';
    if (newCard) cardRef.current?.scrollIntoView({ behavior, block: 'start' });
    else bottomRef.current?.scrollIntoView({ behavior, block: 'nearest' });
    landed.current = true;
  }, [count, newestText, newestOptions, thinking, newCard]);

  function resolveProposal(m: ChatMessage, accept: boolean) {
    if (!m.proposal || m.proposalStatus !== 'pending') return;
    const error = accept ? (onApplyProposal ? onApplyProposal(m.proposal) : "There's no plan to change.") : null;
    chatStore.patch(m.id, { proposalStatus: error ? 'failed' : accept ? 'accepted' : 'rejected', proposalError: error ?? undefined });
  }

  /** Send a message. `about`: the breakdown card whose question it answers, to be read again. */
  async function send(said: string, about?: ChatMessage) {
    const text = said.trim();
    if (!text || chatStore.get().busy) return;
    const card = about?.card;
    const history = chatHistory([...messages, { id: '', role: 'user', content: text }]);
    let reply = newId(); // the message the answer is being written into
    setInput('');
    setAnswering(null);
    chatStore.update(ms => [...ms, { id: newId(), role: 'user', content: text }, { id: reply, role: 'assistant', content: '' }]);
    chatStore.setBusy('thinking');

    // A card goes after the text so far, and any more text after the card
    const addCard = (m: Partial<ChatMessage>) => {
      reply = newId();
      chatStore.update(ms => [...ms, { id: newId(), role: 'assistant', content: '', ...m }, { id: reply, role: 'assistant', content: '' }]);
    };

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history,
          log: library ?? log,
          plan,
          planTopics,
          onScreen,
          goals: goals?.goals.map(({ kind, tuneId, conceptId, label, status, targetDate, nextStep, progressText, stepsDone, stepsTotal }) => ({
            kind, tuneId, conceptId, label, status, targetDate, nextStep, progressText, stepsDone, stepsTotal,
          })),
          reread: card ? `${card.draft.raw}\n(${card.draft.question} ${text})` : undefined,
          today: localDateKey(),
        }),
      });

      // A server error is a JSON body, not the stream: say so instead of leaving an empty bubble
      if (!res.ok || !res.body) throw new Error(`Chat failed (${res.status})`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = '';
      let buffer = '';
      let changed = false;
      let itemAdded = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as ChatEvent;
          if (event.type === 'text') {
            chatStore.setBusy('answering');
            accumulated += event.text;
            chatStore.patch(reply, { content: accumulated });
          } else if (event.type === 'options') {
            chatStore.patch(reply, { options: event.options });
          } else if (event.type === 'changed') {
            changed = true;
          } else {
            chatStore.setBusy('answering');
            accumulated = '';
            if (event.type === 'item-added') {
              changed = true;
              itemAdded = true;
              addCard({ goalAsk: { itemId: event.itemId, topic: event.topic } });
            } else if (event.type === 'assignment') {
              // Read again with your answer: the new card takes the old one's place
              if (about) chatStore.update(ms => ms.filter(m => m.id !== about.id));
              addCard({ card: { draft: event.draft, teacher: card?.teacher } });
            } else {
              addCard({ proposal: event.proposal, proposalStatus: 'pending' });
            }
          }
        }
      }
      if (changed) {
        // A new item: rebuild today's plan with it (refresh only does that when goals changed)
        const told = await refreshPractice();
        if (itemAdded && !told) planChanged();
      }
    } catch {
      chatStore.patch(reply, { content: 'Something went wrong. Try again.' });
    } finally {
      chatStore.setBusy('');
    }
  }

  function sendTyped() {
    send(input, messages.find(m => m.id === answering && m.card && !m.card.saved));
  }

  function typeOwnAnswer(id: string) {
    setAnswering(id);
    inputRef.current?.focus();
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendTyped();
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4">
        {intro}
        {messages.map((m, i) => {
          const isLast = i === messages.length - 1;
          const card = m.proposal || m.card || m.goalAsk;
          const showDots = m.role === 'assistant' && isLast && thinking && !m.content && !card;
          if (m.role === 'assistant' && isLast && !m.content && !card && !thinking && !streaming) {
            return null;
          }
          if (!m.content && !card && !showDots) return null;
          // The breakdown card takes the panel's full width
          if (m.card) {
            return (
              <div key={m.id} ref={m.id === newCard ? cardRef : undefined} className="mb-4 scroll-mt-4">
                <DraftCard
                  state={m.card}
                  onChange={next => chatStore.patch(m.id, { card: next })}
                  onAnswer={answer => send(answer, m)}
                  onOwnAnswer={() => typeOwnAnswer(m.id)}
                  busy={streaming}
                  afterSavedItem={(itemId, topic) => (
                    <GoalAskCard itemId={itemId} topic={topic} answer={m.goalAnswer} onAnswer={goalAnswer => chatStore.patch(m.id, { goalAnswer })} />
                  )}
                />
              </div>
            );
          }
          // Buttons go once the question is answered, by a tap or by typing
          const asking = !!m.options?.length && !messages.slice(i + 1).some(x => x.role === 'user');
          return (
            <div key={m.id} className="mb-4 flex flex-col gap-2">
              <div
                className={`flex items-end gap-2 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
              >
                <Avatar role={m.role} />
                {m.goalAsk ? (
                  <GoalAskCard itemId={m.goalAsk.itemId} topic={m.goalAsk.topic} answer={m.goalAnswer} onAnswer={goalAnswer => chatStore.patch(m.id, { goalAnswer })} />
                ) : m.proposal ? (
                  <ProposalCard
                    proposal={m.proposal}
                    status={m.proposalStatus ?? 'pending'}
                    error={m.proposalError}
                    onAccept={() => resolveProposal(m, true)}
                    onReject={() => resolveProposal(m, false)}
                  />
                ) : showDots ? (
                  <TypingDots />
                ) : (
                  <div
                    className={`max-w-[80%] min-w-0 whitespace-pre-wrap wrap-anywhere rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                      m.role === 'user'
                        ? 'rounded-br-md bg-primary text-primary-foreground'
                        : 'rounded-bl-md bg-muted text-foreground'
                    }`}
                  >
                    {m.content}
                  </div>
                )}
              </div>
              {asking && (
                <div className="pl-8">
                  <AnswerButtons options={m.options!} disabled={streaming} onPick={answer => send(answer)} onOwn={() => typeOwnAnswer(m.id)} />
                </div>
              )}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* One floating capsule, like the phone's session bar: the message, and a round Send */}
      <div className="m-3 flex items-end gap-1 rounded-2xl border border-border bg-card p-1.5 shadow-[0_2px_16px_rgb(0_0_0/0.08)] transition-colors focus-within:border-ring">
        <textarea
          ref={inputRef}
          aria-label="Ask your coach"
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={handleKey}
          placeholder={answering ? 'Your answer…' : 'Ask your coach…'}
          disabled={streaming}
          rows={1}
          className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-base leading-6 text-foreground outline-none placeholder:text-muted-foreground"
        />
        <Button size="icon-lg" onClick={sendTyped} disabled={!input.trim() || streaming} aria-label="Send" className="rounded-full">
          <ArrowUp className="size-5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
