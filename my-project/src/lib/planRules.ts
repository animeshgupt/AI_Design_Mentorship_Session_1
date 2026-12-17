// What Home does with today's plan when your goals change (client-safe, no I/O).
// - Not on the plan screen, or today's session is already logged: leave it (Home shows the recap).
// - You've edited the plan, or a session is under way: ask before replacing it.
// - Otherwise: rebuild it around the new goals.

export type GoalsChangeAction = 'ignore' | 'ask' | 'rebuild';

export function onGoalsChange(s: {
  onPlan: boolean; // Home is showing today's plan (not mid-session or the feedback form)
  loggedToday: boolean; // a session was already logged today
  hasPlan: boolean;
  edited: boolean; // you changed minutes, removed or added items
  sessionInProgress: boolean; // a session was started and saved part-way
}): GoalsChangeAction {
  if (!s.onPlan || (s.loggedToday && !s.hasPlan)) return 'ignore';
  if (s.edited || s.sessionInProgress) return 'ask';
  return 'rebuild';
}
