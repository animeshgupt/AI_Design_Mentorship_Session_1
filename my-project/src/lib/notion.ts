// The Practice Log: your practice items and their history, in Supabase's practice_items table.
// (The file keeps its old name so imports don't change: until 2026-12-22 the log was a Notion
// database. Its rows were copied over with their Notion page ids, and the Notion database is
// no longer read or written.) Server-only.

import { localDateKey } from './dates';
import { supabase } from './supabase';
import type { ItemBreakdown } from './itemBreakdown';

export type PracticeLogEntry = {
  id: string;
  topic: string;
  timesPracticed: number;
  totalMinutes: number;
  lastPracticed: string;
  selfRating: number;
  notes: string;
  sheetMusicUrl: string;
  // Metronome settings — blank means the metronome uses its defaults (4/4, no subdivision, 100 BPM)
  timeSignature: string;
  subdivision: string;
  tempoBpm: number | null;
  // Links to the Foundations library (data/library/library.json) — empty for items that aren't theory
  concepts: string[]; // library concept ids
  pattern: string; // library pattern id, '' if none
  source: string; // "Coach" / "Teacher" / "Me", '' if not set
  tune: string; // tunes catalog id (data/tunes/tunes.json) for tune items, '' otherwise
  // Technique items the coach suggested for a tune (tune field "for:<tune id>"): they're
  // ordinary concept items with a pattern ladder, linked to the tune they prepare you for.
  forTune: string;
  createdAt?: string;
  // Broken down in the Coach chat (degrees, keys, steps): planned as one card per key, with notation
  breakdown?: ItemBreakdown | null;
};

type Row = {
  notion_id: string;
  topic: string;
  last_rating: number | null;
  last_practiced: string | null;
  times_practiced: number | null;
  total_minutes: number | null;
  notes: string | null;
  sheet_music_url: string | null;
  time_signature: string | null;
  subdivision: string | null;
  tempo_bpm: number | null;
  concepts: string[] | null;
  pattern: string | null;
  source: string | null;
  tune: string | null;
  created_at: string | null;
  archived_at: string | null;
  breakdown: ItemBreakdown | null;
};

const TABLE = 'practice_items';
const FOR_TUNE = 'for:';

function check(error: { message: string } | null) {
  if (error) throw new Error(`Practice Log: ${error.message}`);
}

// Items made for Autumn Leaves while the catalog had it in concert E minor. It's now in the key of the
// recording the player opens with (G minor), so these are read in that key. The rows aren't changed.
const RETUNED: [was: string, now: string][] = [
  ['E minor II–V–I – Autumn Leaves', 'G minor II–V–I – Autumn Leaves'],
  ['G major II–V–I – Autumn Leaves', 'Bb major II–V–I – Autumn Leaves'],
  ['E aeolian scale – Autumn Leaves', 'G aeolian scale – Autumn Leaves'],
  ['C major scale – Autumn Leaves', 'Eb major scale – Autumn Leaves'],
];
const retuned = new Map(RETUNED);
const beforeRetune = new Map(RETUNED.map(([was, now]) => [now, was]));

function toEntry(r: Row): PracticeLogEntry {
  return {
    id: r.notion_id,
    topic: retuned.get(r.topic) ?? r.topic ?? '',
    timesPracticed: r.times_practiced ?? 0,
    totalMinutes: r.total_minutes ?? 0,
    lastPracticed: r.last_practiced ?? '',
    selfRating: r.last_rating ?? 0,
    notes: r.notes ?? '',
    sheetMusicUrl: r.sheet_music_url ?? '',
    timeSignature: r.time_signature ?? '',
    subdivision: r.subdivision ?? '',
    tempoBpm: r.tempo_bpm ?? null,
    concepts: r.concepts ?? [],
    pattern: r.pattern ?? '',
    source: r.source ?? '',
    createdAt: r.created_at ?? '',
    breakdown: r.breakdown ?? null,
    ...splitTune(r.tune ?? ''),
  };
}

/** Every item that isn't deleted (archived), oldest first. */
export async function fetchPracticeLog(): Promise<PracticeLogEntry[]> {
  const { data, error } = await supabase.from(TABLE).select('*').order('created_at', { ascending: true });
  check(error);
  return ((data ?? []) as Row[]).filter(r => !r.archived_at).map(toEntry);
}

/** Item id → its raw tune field, deleted items included: what you practiced stays in your history. */
export async function fetchItemTunes(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from(TABLE).select('notion_id, tune');
  check(error);
  return new Map(((data ?? []) as Pick<Row, 'notion_id' | 'tune'>[]).map(r => [r.notion_id, r.tune ?? '']));
}

// The tune field holds either a tune id (the item IS that tune) or "for:<tune id>" (a technique
// item that prepares that tune).
function splitTune(raw: string): { tune: string; forTune: string } {
  const value = raw.trim();
  return value.startsWith(FOR_TUNE) ? { tune: '', forTune: value.slice(FOR_TUNE.length) } : { tune: value, forTune: '' };
}

async function update(id: string, patch: Partial<Row>): Promise<void> {
  const { error } = await supabase.from(TABLE).update({ ...patch, updated_at: new Date().toISOString() }).eq('notion_id', id);
  check(error);
}

async function insert(row: Partial<Row> & { topic: string }): Promise<string> {
  const id = crypto.randomUUID();
  const { error } = await supabase.from(TABLE).insert({
    notion_id: id,
    times_practiced: 0,
    total_minutes: 0,
    last_rating: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...row,
  });
  check(error);
  return id;
}

export async function updateSheetMusicUrl(id: string, url: string): Promise<void> {
  await update(id, { sheet_music_url: url });
}

export async function addPracticeTopic(topic: string, notes: string = ''): Promise<string> {
  return insert({ topic, notes });
}

// The fields the Practice items page can set (add or edit). undefined leaves a field alone;
// null or '' clears it.
export type ItemFields = {
  topic?: string;
  notes?: string;
  conceptId?: string | null;
  pattern?: string | null;
  source?: string | null; // "Me" / "Teacher" / "Coach"
  tempoBpm?: number | null;
  breakdown?: ItemBreakdown | null; // from the Coach chat's breakdown card
};

function itemColumns(f: ItemFields): Partial<Row> {
  const p: Partial<Row> = {};
  if (f.topic !== undefined) p.topic = f.topic;
  if (f.notes !== undefined) p.notes = f.notes ?? '';
  if (f.conceptId !== undefined) p.concepts = f.conceptId ? [f.conceptId] : [];
  if (f.pattern !== undefined) p.pattern = f.pattern ?? '';
  if (f.source !== undefined) p.source = f.source ?? '';
  if (f.tempoBpm !== undefined) p.tempo_bpm = f.tempoBpm ?? null;
  if (f.breakdown !== undefined) p.breakdown = f.breakdown ?? null;
  return p;
}

/** Adds an item from the Practice items page. */
export async function addPracticeItem(f: ItemFields & { topic: string }): Promise<string> {
  return insert({ ...itemColumns(f), topic: f.topic });
}

/** Edits an item from the Practice items page. */
export async function updatePracticeItem(id: string, f: ItemFields): Promise<void> {
  const columns = itemColumns(f);
  // An old title that wasn't edited stays as it's stored
  const was = columns.topic && beforeRetune.get(columns.topic);
  if (was) {
    const { data, error } = await supabase.from(TABLE).select('*').eq('notion_id', id);
    check(error);
    if ((data as Row[] | null)?.[0]?.topic === was) delete columns.topic;
  }
  await update(id, columns);
}

/** Deletes an item from the app: it's marked archived, not erased, so it can be restored. */
export async function archivePracticeItem(id: string): Promise<void> {
  await update(id, { archived_at: new Date().toISOString() });
}

// A tune added from the Tunes tab: a practice item linked to its catalog id and concepts.
export async function addTunePractice(tune: { id: string; title: string; concepts: string[] }): Promise<string> {
  return insert({ topic: tune.title, tune: tune.id, source: 'Me', concepts: tune.concepts });
}

// Practice items the coach suggested for a tune and the player picked (Tunes → "Practice items
// for this tune"): a concept item starting on its ladder's first pattern, linked to the tune.
export async function addTunePrepItem(item: { topic: string; conceptId: string; pattern: string; tuneId: string }): Promise<string> {
  return insert({ topic: item.topic, tune: `${FOR_TUNE}${item.tuneId}`, source: 'Coach', concepts: [item.conceptId], pattern: item.pattern });
}

/** Points an item at a goal: its tune field becomes "for:<goal ref>" (see goalRef in goals.ts). */
export async function setItemGoal(id: string, goalRef: string): Promise<void> {
  await update(id, { tune: `${FOR_TUNE}${goalRef}` });
}

export async function updateTopicFields(id: string, fields: { notes?: string; selfRating?: number }): Promise<void> {
  const patch: Partial<Row> = {};
  if (fields.notes !== undefined) patch.notes = fields.notes;
  if (fields.selfRating !== undefined) patch.last_rating = fields.selfRating;
  await update(id, patch);
}

// Moves an item up its pattern ladder (src/lib/progression.ts) — the next session uses it.
export async function updatePracticePattern(id: string, patternId: string): Promise<void> {
  await update(id, { pattern: patternId });
}

export async function updatePracticeEntry(
  id: string,
  current: { timesPracticed: number; totalMinutes: number },
  u: { minutesPracticed: number; selfRating: number; tempoBpm?: number; practicedAt?: string }
): Promise<void> {
  await update(id, {
    times_practiced: current.timesPracticed + 1,
    total_minutes: current.totalMinutes + u.minutesPracticed,
    last_practiced: u.practicedAt ?? localDateKey(),
    // The rating is optional: unrated (0) keeps the last one you gave
    ...(u.selfRating > 0 ? { last_rating: u.selfRating } : {}),
    // Only present when the tempo was changed mid-session — becomes next session's starting tempo
    ...(u.tempoBpm !== undefined ? { tempo_bpm: u.tempoBpm } : {}),
  });
}
