// Server-only: setting a goal from anywhere (Tunes, Foundations, the coach chat) goes through
// here, so a goal always has a Practice Log item to rate and log: the tune's own item for a
// tune goal, or one item for the skill's concept (on its pattern ladder) for a skill goal.

import { shownTitle, storedTitle } from './notation';
import { addGoal, fetchGoals, goalRef, GoalsNotMigratedError, setGoalStatus, type Goal } from './goals';
import { addTunePractice, addTunePrepItem, fetchPracticeLog, setItemGoal } from './notion';
import { tunePrep } from './tunePrep';
import { fetchProgress } from './tuneProgress';
import { ladderState, stepText } from './tuneLadder';
import { getConcept, ladderFor } from './library';
import { findTune } from './tunesStore';
import { checkGoals, type StaleGoal } from './goalCheck';
import type { PracticeLogEntry } from './notion';

export { GoalsNotMigratedError };

export async function setGoal(input: {
  tuneId?: string;
  conceptId?: string;
  label?: string;
  targetDate?: string | null;
  items?: string[]; // tune goals: ids of the coach's suggestions (tunePrep) to add as practice items
  replaceId?: string; // all active slots full: move this active goal to Up next to make room
  // Make an existing practice item a goal: it becomes the goal's first item (keeping its
  // history and pattern) instead of a new one being created
  fromItemId?: string;
  finishPattern?: string | null; // skills: finish once this pattern is learned in all 12 keys
}): Promise<{ goal: Goal; title: string; itemAdded: boolean }> {
  if (input.replaceId) await setGoalStatus(input.replaceId, 'next', { promote: false });
  const fromItem = input.fromItemId ? (await fetchPracticeLog()).find(e => e.id === input.fromItemId) : undefined;
  if (input.fromItemId && !fromItem) throw new Error("Couldn't find that practice item");
  if (input.tuneId) {
    const tune = await findTune(input.tuneId);
    if (!tune) throw new Error('Unknown tune');
    const goal = await addGoal({ kind: 'tune', tuneId: tune.id, targetDate: input.targetDate });
    if (input.items?.length) await addPrepItems(tune.id, input.items);
    // A technique item made into this tune's goal joins it (the tune's own item already belongs)
    if (fromItem && fromItem.tune !== tune.id) await setItemGoal(fromItem.id, goalRef(goal));
    const log = await fetchPracticeLog();
    let itemAdded = false;
    if (!log.some(e => e.tune === tune.id)) {
      await addTunePractice({ id: tune.id, title: tune.title, concepts: tune.concepts.filter(c => getConcept(c)) });
      itemAdded = true;
    }
    return { goal, title: tune.title, itemAdded };
  }
  // A practice item made into a goal brings its own Foundations concept, so the goal gets the
  // pattern ladder, key progress and the tile's Next line
  const conceptId = input.conceptId ?? fromItem?.concepts.find(c => getConcept(c));
  const concept = conceptId ? getConcept(conceptId) : undefined;
  if (input.conceptId && !concept) throw new Error('Unknown skill');
  if (fromItem) {
    // A skill goal from an item: with its Foundations concept if it has one, else just its label
    const label = input.label?.trim() || shownTitle(fromItem.topic);
    const goal = await addGoal({ kind: 'skill', conceptId: concept?.id ?? null, label, targetDate: input.targetDate, finishPattern: input.finishPattern });
    await setItemGoal(fromItem.id, goalRef(goal));
    return { goal, title: label, itemAdded: false };
  }
  if (!concept) throw new Error('Unknown skill');
  const label = input.label?.trim() || concept.name;
  const goal = await addGoal({ kind: 'skill', conceptId: concept.id, label, targetDate: input.targetDate, finishPattern: input.finishPattern });
  const ref = `skill:${concept.id}`;
  const log = await fetchPracticeLog();
  let itemAdded = false;
  if (!log.some(e => e.forTune === ref)) {
    await addTunePrepItem({ topic: storedTitle(label), conceptId: concept.id, pattern: ladderFor(concept.type)[0] ?? '', tuneId: ref });
    itemAdded = true;
  }
  return { goal, title: label, itemAdded };
}

const norm = (s: string) => s.toLowerCase().replace(/[–—-]/g, '-').replace(/\s+/g, ' ').trim();

/** The coach's suggested practice items for a tune, and which are already in the Practice Log. */
export async function prepFor(tuneId: string) {
  const tune = await findTune(tuneId);
  if (!tune) return null;
  const all = tunePrep(tune).suggestions;
  const log = await fetchPracticeLog();
  const topics = new Set(log.map(e => norm(e.topic)));
  const existing = all.filter(s => topics.has(norm(s.topic))).map(s => s.id);
  // The tune itself comes with the goal, learned on the ladder: say where it starts
  const { rows } = await fetchProgress(tune.id).catch(() => ({ rows: [] }));
  const next = tune.chordChanges.length ? ladderState(tune.chordChanges, rows).next : null;
  const melody = !tune.chordChanges.length
    ? 'The tune: listen, then the melody by ear from the recording'
    : `The tune, one step a session (first: ${stepText(next)}), with listening between sessions`;
  return { tune, all, existing, melody };
}

/** Adds the ticked suggestions as Coach items linked to the tune, skipping any already there. */
export async function addPrepItems(tuneId: string, ids: string[]): Promise<string[]> {
  const data = await prepFor(tuneId);
  if (!data) throw new Error('Unknown tune');
  const added: string[] = [];
  for (const s of data.all.filter(s => ids.includes(s.id) && !data.existing.includes(s.id))) {
    await addTunePrepItem({ topic: s.topic, conceptId: s.conceptId, pattern: s.pattern, tuneId: data.tune.id });
    added.push(s.id);
  }
  return added;
}

/** "Add to goal…": move a practice item under a goal. */
export async function moveItemToGoal(goalId: string, itemId: string): Promise<void> {
  const goal = (await fetchGoals()).goals.find(g => g.id === goalId);
  if (!goal) throw new Error('Unknown goal');
  await setItemGoal(itemId, goalRef(goal));
}

/** The goal check (see goalCheck.ts), with the titles of the goal tunes still in Tunes. */
export async function checkGoalsNow(goals: Goal[], log: PracticeLogEntry[]): Promise<{ live: Goal[]; stale: StaleGoal[] }> {
  const tuneTitles: Record<string, string> = {};
  for (const g of goals) {
    if (!g.tuneId || g.status === 'done') continue;
    const tune = await findTune(g.tuneId);
    if (tune) tuneTitles[g.tuneId] = tune.title;
  }
  return checkGoals(goals, log, { tuneTitles });
}

/** "Put the item back" on a flagged goal: the tune's own item, or the skill's first item. */
export async function restoreGoalItem(goalId: string): Promise<void> {
  const goal = (await fetchGoals()).goals.find(g => g.id === goalId);
  if (!goal) throw new Error('Unknown goal');
  if (goal.kind === 'tune' && goal.tuneId) {
    await setGoal({ tuneId: goal.tuneId });
  } else if (goal.conceptId) {
    await setGoal({ conceptId: goal.conceptId, label: goal.label });
  } else {
    throw new Error("This goal's item can't be put back. Remove the goal, or make another item a goal.");
  }
}
