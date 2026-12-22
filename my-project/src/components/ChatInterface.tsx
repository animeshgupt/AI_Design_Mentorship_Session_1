'use client';

import { useState, useRef, useEffect, type ReactNode } from 'react';
import { ArrowUp, Music, User, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { usePracticeData } from '@/components/PracticeData';
import { DraftCard } from '@/components/TeacherWork';
import type { AssignmentDraft } from '@/lib/assignments';
import { localDateKey } from '@/lib/dates';

type ProposalStatus = 'pending' | 'accepted' | 'rejected';

type Message = {
  role: 'user' | 'assistant';
  content: string;
  proposal?: PlanProposal;
  proposalStatus?: ProposalStatus;
  draft?: AssignmentDraft; // a breakdown of something to practise, to check and save
  goalAsk?: { itemId: string; topic: string }; // a practice item just added: make it a goal too?
};

/** After the chat adds a practice item: it's in the next plan; should it also be a goal? */
function GoalAskCard({ itemId, topic }: { itemId: string; topic: string }) {
  const { goalAction } = usePracticeData();
  const [state, setState] = useState<'ask' | 'saving' | 'goal' | 'no'>('ask');
  const [error, setError] = useState('');
  async function makeGoal() {
    setState('saving');
    setError('');
    try {
      await goalAction('POST', { fromItemId: itemId });
      setState('goal');
    } catch (e) {
      setError((e as Error).message);
      setState('ask');
    }
  }
  return (
    <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">&ldquo;{topic}&rdquo; is in your next plan. Make it a goal too?</p>
      {state === 'goal' ? (
        <p className="mt-2 text-xs font-medium text-primary">Set as a goal. See Goals for its slot.</p>
      ) : state === 'no' ? (
        <p className="mt-2 text-xs text-muted-foreground">Kept as a practice item.</p>
      ) : (
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={makeGoal} disabled={state === 'saving'}>
            <Check />
            Make it a goal
          </Button>
          <Button size="sm" variant="outline" onClick={() => setState('no')} disabled={state === 'saving'}>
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
      return `Add "${p.newTopic}"${p.minutes ? ` (${p.minutes} min)` : ''} to today's plan`;
    case 'remove':
      return `Remove "${p.targetTopic}" from today's plan`;
    case 'adjust_minutes':
      return `Change "${p.targetTopic}" to ${p.minutes} min`;
    case 'swap':
      return `Swap "${p.targetTopic}" for "${p.newTopic}"${p.minutes ? ` (${p.minutes} min)` : ''}`;
    default:
      return 'Proposed change';
  }
}

function ProposalCard({
  proposal,
  status,
  onAccept,
  onReject,
}: {
  proposal: PlanProposal;
  status: ProposalStatus;
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-border bg-card p-3 text-sm">
      <p className="font-medium text-foreground">{proposalSummary(proposal)}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{proposal.reason}</p>
      {status === 'pending' ? (
        <div className="mt-2 flex gap-2">
          <Button size="sm" onClick={onAccept}>
            <Check />
            Accept
          </Button>
          <Button size="sm" variant="outline" onClick={onReject}>
            <X />
            Reject
          </Button>
        </div>
      ) : (
        <p className={`mt-2 text-xs font-medium ${status === 'accepted' ? 'text-primary' : 'text-muted-foreground'}`}>
          {status === 'accepted' ? 'Applied to today\'s plan' : 'Dismissed'}
        </p>
      )}
    </div>
  );
}

export default function ChatInterface({
  log,
  plan,
  onApplyProposal,
  intro,
}: {
  log: PracticeLogEntry[];
  plan: string;
  onApplyProposal?: (proposal: PlanProposal) => void;
  /** Shown above the first message, and scrolls with them. */
  intro?: ReactNode;
}) {
  const { refresh: refreshPractice, planChanged } = usePracticeData(); // chat can change goals and practice items
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [thinking, setThinking] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // The box is one line tall and grows with what you type
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (input) el.style.height = `${el.scrollHeight}px`;
  }, [input]);

  useEffect(() => {
    if (messages.length) bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, thinking]);

  function resolveProposal(index: number, status: ProposalStatus) {
    const target = messages[index];
    if (!target?.proposal || target.proposalStatus !== 'pending') return;
    if (status === 'accepted') onApplyProposal?.(target.proposal);
    setMessages(m => {
      const t = m[index];
      if (!t?.proposal || t.proposalStatus !== 'pending') return m;
      const next = [...m];
      next[index] = { ...t, proposalStatus: status };
      return next;
    });
  }

  async function send() {
    const text = input.trim();
    if (!text || streaming) return;

    // The model needs non-empty turns that alternate: cards become a short note, empty turns go,
    // and two assistant turns in a row are joined
    const history: { role: 'user' | 'assistant'; content: string }[] = [];
    for (const m of messages) {
      const content = m.draft
        ? `(Showed a breakdown card for "${m.draft.title}" to check and save.)`
        : m.goalAsk
          ? `(Asked on a card whether "${m.goalAsk.topic}" should also be a goal.)`
          : m.content.trim();
      if (!content) continue;
      const last = history.at(-1);
      if (last && last.role === m.role) last.content += `\n${content}`;
      else history.push({ role: m.role, content });
    }
    const next: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(next);
    setInput('');
    setStreaming(true);
    setThinking(true);

    setMessages(m => [...m, { role: 'assistant', content: '' }]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [...history, { role: 'user', content: text }], log, plan, today: localDateKey() }),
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
          const event = JSON.parse(line);
          if (event.type === 'text') {
            if (accumulated === '') setThinking(false);
            accumulated += event.text;
            setMessages(m => [...m.slice(0, -1), { role: 'assistant', content: accumulated }]);
          } else if (event.type === 'changed') {
            changed = true;
          } else if (event.type === 'item-added') {
            changed = true;
            itemAdded = true;
            setThinking(false);
            setMessages(m => [...m, { role: 'assistant', content: '', goalAsk: { itemId: event.itemId, topic: event.topic } }, { role: 'assistant', content: accumulated }]);
            accumulated = '';
          } else if (event.type === 'assignment') {
            setThinking(false);
            setMessages(m => [...m, { role: 'assistant', content: '', draft: event.draft }, { role: 'assistant', content: accumulated }]);
            accumulated = '';
          } else if (event.type === 'proposal') {
            setThinking(false);
            setMessages(m => [
              ...m,
              { role: 'assistant', content: '', proposal: event.proposal, proposalStatus: 'pending' },
              { role: 'assistant', content: accumulated },
            ]);
            accumulated = '';
          }
        }
      }
      if (changed) {
        // A new item: rebuild today's plan with it (refresh only does that when goals changed)
        const told = await refreshPractice();
        if (itemAdded && !told) planChanged();
      }
    } catch {
      setMessages(m => [
        ...m.slice(0, -1),
        { role: 'assistant', content: 'Something went wrong. Try again.' },
      ]);
    } finally {
      setStreaming(false);
      setThinking(false);
    }
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4">
        {intro}
        {messages.map((m, i) => {
          const isLast = i === messages.length - 1;
          const card = m.proposal || m.draft || m.goalAsk;
          const showDots = m.role === 'assistant' && isLast && thinking && !m.content && !card;
          if (m.role === 'assistant' && isLast && !m.content && !card && !thinking && !streaming) {
            return null;
          }
          if (!m.content && !card && !showDots) return null;
          // The breakdown card takes the panel's full width
          if (m.draft) {
            return (
              <div key={i} className="mb-4">
                <DraftCard initial={m.draft} afterSavedItem={(itemId, topic) => <GoalAskCard itemId={itemId} topic={topic} />} />
              </div>
            );
          }
          return (
            <div
              key={i}
              className={`mb-4 flex items-end gap-2 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
            >
              <Avatar role={m.role} />
              {m.goalAsk ? (
                <GoalAskCard itemId={m.goalAsk.itemId} topic={m.goalAsk.topic} />
              ) : m.proposal ? (
                <ProposalCard
                  proposal={m.proposal}
                  status={m.proposalStatus ?? 'pending'}
                  onAccept={() => resolveProposal(i, 'accepted')}
                  onReject={() => resolveProposal(i, 'rejected')}
                />
              ) : showDots ? (
                <TypingDots />
              ) : (
                <div
                  className={`max-w-[80%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'rounded-br-md bg-primary text-primary-foreground'
                      : 'rounded-bl-md bg-muted text-foreground'
                  }`}
                >
                  {m.content}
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
          placeholder="Ask your coach…"
          disabled={streaming}
          rows={1}
          className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-3 py-2.5 text-base leading-6 text-foreground outline-none placeholder:text-muted-foreground"
        />
        <Button size="icon-lg" onClick={send} disabled={!input.trim() || streaming} aria-label="Send" className="rounded-full">
          <ArrowUp className="size-5" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
