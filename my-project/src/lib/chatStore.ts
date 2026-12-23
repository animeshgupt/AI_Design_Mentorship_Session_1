// The Coach chat's conversation, kept outside the panel: starting or leaving a session swaps the
// whole screen, and an answer still arriving has to land in the same conversation. It's saved per
// day and per person in this browser, so a refresh keeps it too; a new day starts a new one.

import { shownTitle } from '@/lib/notation';
import type { AssignmentDraft } from '@/lib/assignments';
import { localDateKey } from '@/lib/dates';
import { personStorage } from '@/lib/personStorage';
import type { PlanProposal } from '@/lib/planProposal';

export type ProposalStatus = 'pending' | 'accepted' | 'rejected' | 'failed';
export type GoalAnswer = 'goal' | 'no';

/** A breakdown card: the draft as you've changed it, whose it is, and what it was saved as. */
export type DraftState = { draft: AssignmentDraft; teacher?: boolean; saved?: { itemId?: string } };

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  options?: string[]; // answers to the question it ends with, as buttons
  proposal?: PlanProposal;
  proposalStatus?: ProposalStatus;
  proposalError?: string; // why it couldn't be made
  card?: DraftState; // something to practise, to check and save
  goalAsk?: { itemId: string; topic: string }; // a practice item just added: make it a goal too?
  goalAnswer?: GoalAnswer; // for goalAsk, or for the card's saved item
};

export type ChatState = { messages: ChatMessage[]; busy: '' | 'thinking' | 'answering' };

const PREFIX = 'jazz-coach:chat:';
const KEEP = 80; // messages saved
export const newId = () => Math.random().toString(36).slice(2); // randomUUID needs https
export const EMPTY_CHAT: ChatState = { messages: [], busy: '' };
export const CUT_OFF = 'That answer was cut off. Ask again.';

/** What was saved, made whole: an answer the page never finished getting says so. */
export function restore(messages: ChatMessage[]): ChatMessage[] {
  const kept = messages.filter(m => m.content || m.proposal || m.card || m.goalAsk);
  if (kept.at(-1)?.role === 'user') kept.push({ id: newId(), role: 'assistant', content: CUT_OFF });
  return kept;
}

let state: ChatState = EMPTY_CHAT;
let day = ''; // the day the conversation in memory belongs to
const listeners = new Set<() => void>();

function set(next: ChatState) {
  state = next;
  listeners.forEach(fn => fn());
}

function save() {
  try {
    for (const k of personStorage.keys()) {
      if (k.startsWith(PREFIX) && k !== PREFIX + day) personStorage.removeItem(k);
    }
    personStorage.setItem(PREFIX + day, JSON.stringify(state.messages.slice(-KEEP)));
  } catch {
    // Storage unavailable or full: the conversation just won't survive a refresh
  }
}

export const chatStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  get: () => state,
  /** Bring back today's conversation. Does nothing when it's already here. */
  open() {
    const today = localDateKey();
    if (day === today || state.busy) return;
    day = today;
    let messages: ChatMessage[] = [];
    try {
      messages = restore(JSON.parse(personStorage.getItem(PREFIX + today) ?? '[]') as ChatMessage[]);
    } catch {
      // Unreadable: start fresh
    }
    set({ messages, busy: '' });
  },
  update(change: (messages: ChatMessage[]) => ChatMessage[]) {
    set({ ...state, messages: change(state.messages) });
    save();
  },
  patch(id: string, p: Partial<ChatMessage>) {
    chatStore.update(ms => ms.map(m => (m.id === id ? { ...m, ...p } : m)));
  },
  setBusy(busy: ChatState['busy']) {
    if (state.busy !== busy) set({ ...state, busy });
  },
};

const HISTORY = 30; // messages the coach is reminded of

const PROPOSAL_OUTCOME: Record<ProposalStatus, string> = {
  pending: 'not answered yet',
  accepted: 'they accepted it; it is in the plan',
  rejected: 'they turned it down',
  failed: "it couldn't be made",
};

/**
 * The conversation as the model takes it: turns that alternate, start with the user and are never
 * empty. Cards become a short note of what was shown and what came of it.
 */
export function chatHistory(messages: ChatMessage[]): { role: 'user' | 'assistant'; content: string }[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const m of messages.slice(-HISTORY)) {
    const p = m.proposal;
    const content = m.card
      ? `(Showed a breakdown card for "${m.card.draft.title}": ${m.card.saved ? 'they saved it' : 'not saved yet'}.)`
      : p
        ? `(Suggested on a card: ${p.action} ${[p.targetTopic, p.newTopic].filter(Boolean).map(t => `"${shownTitle(t!)}"`).join(' → ')}${p.minutes ? `, ${p.minutes} min` : ''}; ${PROPOSAL_OUTCOME[m.proposalStatus ?? 'pending']}.)`
        : m.goalAsk
          ? `(Asked on a card whether "${shownTitle(m.goalAsk.topic)}" should also be a goal.)`
          : m.content.trim();
    if (!content || (!out.length && m.role === 'assistant')) continue;
    const last = out.at(-1);
    if (last && last.role === m.role) last.content += `\n${content}`;
    else out.push({ role: m.role, content });
  }
  return out;
}
