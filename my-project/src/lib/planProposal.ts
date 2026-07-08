// Shared shape for a coach-proposed change to *today's* session plan.
// Proposals are never applied server-side — they're surfaced to the user
// as a confirmation card and only take effect when explicitly accepted.

export type PlanProposal = {
  id: string;
  action: 'add' | 'remove' | 'adjust_minutes' | 'swap';
  targetTopic?: string; // topic being removed / adjusted / swapped out
  newTopic?: string; // topic being added / swapped in — must exist in the inventory
  minutes?: number;
  reason: string;
};
