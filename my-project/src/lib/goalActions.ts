// Server-only: setting a goal from anywhere (Tunes, Foundations, the coach chat) goes through
// here, so a goal always has a Practice Log item to rate and log: the tune's own item for a
// tune goal, or one item for the skill's concept (on its pattern ladder) for a skill goal.

import { addGoal, fetchGoals, goalRef, GoalsNotMigratedError, setGoalStatus, type Goal } from './goals';
import { addTunePractice, addTunePrepItem, fetchPracticeLog, setItemGoal } from './notion';
import { tunePrep } from './tunePrep';
import { formParts } from './tuneStage';
import { fetchSegments } from './tuneSegments';
import { getConcept, ladderFor } from './library';
import { findTune } from './tunesStore';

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
  const concept = input.conceptId ? getConcept(input.conceptId) : undefined;
  if (input.conceptId && !concept) throw new Error('Unknown skill');
  if (fromItem) {
    // A skill goal from an item: with its Foundations concept if it has one, else just its label
    const label = input.label?.trim() || fromItem.topic;
    const goal = await addGoal({ kind: 'skill', conceptId: concept?.id ?? null, label, targetDate: input.targetDate });
    await setItemGoal(fromItem.id, goalRef(goal));
    return { goal, title: label, itemAdded: false };
  }
  if (!concept) throw new Error('Unknown skill');
  const label = input.label?.trim() || concept.name;
  const goal = await addGoal({ kind: 'skill', conceptId: concept.id, label, targetDate: input.targetDate });
  const ref = `skill:${concept.id}`;
  const log = await fetchPracticeLog();
  let itemAdded = false;
  if (!log.some(e => e.forTune === ref)) {
    await addTunePrepItem({ topic: label, conceptId: concept.id, pattern: ladderFor(concept.type)[0] ?? '', tuneId: ref });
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
  // The melody comes with the tune item itself: its next part to learn, by ear
  const parts = formParts(tune.chordChanges);
  const { segments } = await fetchSegments(tune.id).catch(() => ({ segments: [] as { startBar: number; endBar: number }[] }));
  const learned = new Set(segments.map(s => `${s.startBar}-${s.endBar}`));
  const next = parts.find(p => !learned.has(`${p.startBar}-${p.endBar}`));
  const melody = !parts.length
    ? 'Melody, by ear from the recording'
    : next
      ? `Melody: ${/^[A-Z]$/.test(next.label) ? `${next.label} section` : 'the first part'}, by ear from the recording`
      : 'Melody: the whole tune, by ear from the recording';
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
