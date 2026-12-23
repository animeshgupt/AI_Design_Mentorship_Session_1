// A change the coach suggested to today's plan, checked and carried out. The chat API checks it
// before showing the card, and the page checks again when you accept (the plan may have moved on).
// A change that can't be made says why: the card never says "applied" when nothing changed.

import { shownTitle } from './notation';
import type { PlanProposal } from './planProposal';

type Named = { topic: string };
type PlanLine = { notionId: string; topic: string; minutes: number; why: string; isTechnique: boolean };
type Item = { id: string; topic: string };

const plain = (s: string) =>
  s
    .toLowerCase()
    .replace(/♭/g, 'b')
    .replace(/♯/g, '#')
    .replace(/[^\p{L}\p{N}#]+/gu, ' ')
    .trim();

/**
 * The one entry the coach meant: the same name, or the only one whose name holds it (or is held by it).
 * `read` is how the name was given: shownTitle for the coach, who knows items by the titles the player
 * sees; a card carries the stored one.
 */
export function findByName<T extends Named>(name: string | undefined, list: T[], read = (topic: string) => topic): T | null {
  const wanted = plain(name ?? '');
  if (!wanted) return null;
  const same = list.find(x => read(x.topic) === name) ?? list.find(x => plain(read(x.topic)) === wanted);
  if (same) return same;
  const close = list.filter(x => ` ${plain(read(x.topic))} `.includes(` ${wanted} `) || ` ${wanted} `.includes(` ${plain(read(x.topic))} `));
  return close.length === 1 ? close[0] : null;
}

const notInPlan = (name?: string) => `Couldn't find "${name ?? 'that item'}" in today's plan.`;
const notInItems = (name?: string) => `Couldn't find "${name ?? 'that item'}" in your practice items.`;

/** The proposal with the exact names it's about, or why it can't be made. */
export function checkPlanChange(p: PlanProposal, plan: Named[], items: Named[], read = (topic: string) => topic): { proposal: PlanProposal } | { error: string } {
  const out = { ...p };
  if (p.action !== 'add') {
    const target = findByName(p.targetTopic, plan, read);
    if (!target) return { error: notInPlan(p.targetTopic) };
    out.targetTopic = target.topic;
  }
  if (p.action === 'remove' && plan.length <= 1) return { error: "That's the only item in today's plan." };
  if (p.action === 'adjust_minutes' && !(p.minutes && p.minutes > 0)) return { error: 'No new time was given.' };
  if (p.action === 'add' || p.action === 'swap') {
    const item = findByName(p.newTopic, items, read);
    if (!item) return { error: notInItems(p.newTopic) };
    if (plan.some(i => i.topic === item.topic)) return { error: `"${shownTitle(item.topic)}" is already in today's plan.` };
    out.newTopic = item.topic;
  }
  if (out.minutes !== undefined) out.minutes = Math.max(1, Math.round(out.minutes));
  return { proposal: out };
}

/** Today's items with the change made, or why it couldn't be. */
export function applyPlanChange<T extends PlanLine>(plan: T[], items: Item[], p: PlanProposal): { items: T[] } | { error: string } {
  const checked = checkPlanChange(p, plan, items);
  if ('error' in checked) return checked;
  const { action, targetTopic, newTopic, minutes, reason } = checked.proposal;
  const at = plan.findIndex(i => i.topic === targetTopic);
  const next = [...plan];
  if (action === 'remove') next.splice(at, 1);
  else if (action === 'adjust_minutes') next[at] = { ...next[at], minutes: minutes! };
  else {
    const item = items.find(i => i.topic === newTopic)!;
    if (plan.some(i => i.notionId === item.id)) return { error: `"${shownTitle(item.topic)}" is already in today's plan.` };
    const line = { notionId: item.id, topic: item.topic, minutes: minutes ?? (action === 'swap' ? next[at].minutes : 10), why: reason, isTechnique: false } as T;
    if (action === 'swap') next[at] = line;
    else next.push(line);
  }
  return { items: next };
}
