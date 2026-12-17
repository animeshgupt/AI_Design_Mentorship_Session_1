import { Client } from '@notionhq/client';

export type PracticeLogEntry = {
  id: string;
  topic: string;
  timesPracticed: number;
  totalMinutes: number;
  lastPracticed: string;
  selfRating: number;
  notes: string;
  sheetMusicUrl: string;
  // Metronome settings — blank in Notion means the metronome uses its defaults (4/4, no subdivision, 100 BPM)
  timeSignature: string;
  subdivision: string;
  tempoBpm: number | null;
  // Links to the Foundations library (data/library/library.json) — empty for items that aren't theory
  concepts: string[]; // library concept ids (Notion multi-select "Concept")
  pattern: string; // library pattern id (Notion select "Pattern"), '' if none
  source: string; // "Coach" / "Teacher" / "Me", '' if not set
  tune: string; // tunes catalog id (data/tunes/tunes.json) for tune items, '' otherwise
  // Technique items the coach suggested for a tune (Tune field "for:<tune id>"): they're
  // ordinary concept items with a pattern ladder, linked to the tune they prepare you for.
  forTune: string;
  createdAt?: string; // when the page was made (Notion's created_time)
};

const FOR_TUNE = 'for:';

export async function fetchPracticeLog(): Promise<PracticeLogEntry[]> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  // Every page, not just the first 100: the goal check would read a missing item as deleted
  const results: any[] = [];
  let cursor: string | undefined;
  do {
    const response = await notion.databases.query({
      database_id: process.env.NOTION_DATABASE_ID!,
      ...(cursor ? { start_cursor: cursor } : {}),
    });
    results.push(...response.results);
    cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return results.map((page: any) => {
    const props = page.properties;
    return {
      id: page.id,
      topic: props['Topic']?.title?.[0]?.plain_text ?? '',
      timesPracticed: props['Times Practiced']?.number ?? 0,
      totalMinutes: props['Total Minutes']?.number ?? 0,
      lastPracticed: props['Last Practiced']?.date?.start ?? '',
      selfRating: props['Self Rating']?.number ?? 0,
      notes: props['Notes']?.rich_text?.[0]?.plain_text ?? '',
      sheetMusicUrl: props['Sheet Music']?.url ?? '',
      timeSignature: props['Time Signature']?.select?.name ?? '',
      subdivision: props['Subdivision']?.select?.name ?? '',
      tempoBpm: props['Tempo (BPM)']?.number ?? null,
      concepts: (props['Concept']?.multi_select ?? []).map((o: { name: string }) => o.name),
      pattern: props['Pattern']?.select?.name ?? '',
      source: props['Source']?.select?.name ?? '',
      createdAt: page.created_time ?? '',
      ...splitTune((props['Tune']?.rich_text ?? []).map((t: { plain_text: string }) => t.plain_text).join('')),
    };
  });
}

// The Tune field holds either a tune id (the item IS that tune) or "for:<tune id>" (a technique
// item that prepares that tune).
function splitTune(raw: string): { tune: string; forTune: string } {
  const value = raw.trim();
  return value.startsWith(FOR_TUNE) ? { tune: '', forTune: value.slice(FOR_TUNE.length) } : { tune: value, forTune: '' };
}

export async function updateSheetMusicUrl(id: string, url: string): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  await notion.pages.update({
    page_id: id,
    properties: {
      'Sheet Music': { url },
    },
  });
}

export async function addPracticeTopic(topic: string, notes: string = ''): Promise<string> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const page = await notion.pages.create({
    parent: { database_id: process.env.NOTION_DATABASE_ID! },
    properties: {
      'Topic': { title: [{ text: { content: topic } }] },
      'Times Practiced': { number: 0 },
      'Total Minutes': { number: 0 },
      'Self Rating': { number: 0 },
      ...(notes ? { 'Notes': { rich_text: [{ text: { content: notes } }] } } : {}),
    },
  });

  return page.id;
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
};

function itemProperties(f: ItemFields): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (f.topic !== undefined) p['Topic'] = { title: [{ text: { content: f.topic } }] };
  if (f.notes !== undefined) p['Notes'] = { rich_text: f.notes ? [{ text: { content: f.notes } }] : [] };
  if (f.conceptId !== undefined) p['Concept'] = { multi_select: f.conceptId ? [{ name: f.conceptId }] : [] };
  if (f.pattern !== undefined) p['Pattern'] = { select: f.pattern ? { name: f.pattern } : null };
  if (f.source !== undefined) p['Source'] = { select: f.source ? { name: f.source } : null };
  if (f.tempoBpm !== undefined) p['Tempo (BPM)'] = { number: f.tempoBpm ?? null };
  return p;
}

/** Adds an item from the Practice items page. */
export async function addPracticeItem(f: ItemFields & { topic: string }): Promise<string> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  const page = await notion.pages.create({
    parent: { database_id: process.env.NOTION_DATABASE_ID! },
    properties: {
      ...itemProperties(f),
      'Times Practiced': { number: 0 },
      'Total Minutes': { number: 0 },
      'Self Rating': { number: 0 },
    } as never,
  });
  return page.id;
}

/** Edits an item from the Practice items page. */
export async function updatePracticeItem(id: string, f: ItemFields): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  await notion.pages.update({ page_id: id, properties: itemProperties(f) as never });
}

/** Deletes an item from the app: its Notion page goes to Notion's trash, where it can be restored. */
export async function archivePracticeItem(id: string): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  await notion.pages.update({ page_id: id, archived: true });
}

// A tune added from the Tunes tab: a practice item linked to its catalog id and concepts.
export async function addTunePractice(tune: { id: string; title: string; concepts: string[] }): Promise<string> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const page = await notion.pages.create({
    parent: { database_id: process.env.NOTION_DATABASE_ID! },
    properties: {
      'Topic': { title: [{ text: { content: tune.title } }] },
      'Tune': { rich_text: [{ text: { content: tune.id } }] },
      'Source': { select: { name: 'Me' } },
      ...(tune.concepts.length ? { 'Concept': { multi_select: tune.concepts.map(name => ({ name })) } } : {}),
      'Times Practiced': { number: 0 },
      'Total Minutes': { number: 0 },
      'Self Rating': { number: 0 },
    },
  });

  return page.id;
}

// Practice items the coach suggested for a tune and the player picked (Tunes → "Practice items
// for this tune"): a concept item starting on its ladder's first pattern, linked to the tune.
export async function addTunePrepItem(item: {
  topic: string;
  conceptId: string;
  pattern: string;
  tuneId: string;
}): Promise<string> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const page = await notion.pages.create({
    parent: { database_id: process.env.NOTION_DATABASE_ID! },
    properties: {
      'Topic': { title: [{ text: { content: item.topic } }] },
      'Tune': { rich_text: [{ text: { content: `${FOR_TUNE}${item.tuneId}` } }] },
      'Source': { select: { name: 'Coach' } },
      'Concept': { multi_select: [{ name: item.conceptId }] },
      ...(item.pattern ? { 'Pattern': { select: { name: item.pattern } } } : {}),
      'Times Practiced': { number: 0 },
      'Total Minutes': { number: 0 },
      'Self Rating': { number: 0 },
    },
  });

  return page.id;
}

/** Points an item at a goal: its Tune field becomes "for:<goal ref>" (see goalRef in goals.ts). */
export async function setItemGoal(id: string, goalRef: string): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  await notion.pages.update({
    page_id: id,
    properties: { 'Tune': { rich_text: [{ text: { content: `${FOR_TUNE}${goalRef}` } }] } },
  });
}

export async function updateTopicFields(
  id: string,
  fields: { notes?: string; selfRating?: number }
): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const properties: Record<string, any> = {};
  if (fields.notes !== undefined) {
    properties['Notes'] = { rich_text: [{ text: { content: fields.notes } }] };
  }
  if (fields.selfRating !== undefined) {
    properties['Self Rating'] = { number: fields.selfRating };
  }

  await notion.pages.update({ page_id: id, properties });
}

// Moves an item up its pattern ladder (src/lib/progression.ts) — the next session uses it.
export async function updatePracticePattern(id: string, patternId: string): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  await notion.pages.update({ page_id: id, properties: { Pattern: { select: { name: patternId } } } });
}

export async function updatePracticeEntry(
  id: string,
  current: { timesPracticed: number; totalMinutes: number },
  update: { minutesPracticed: number; selfRating: number; tempoBpm?: number; practicedAt?: string }
): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  await notion.pages.update({
    page_id: id,
    properties: {
      'Times Practiced': { number: current.timesPracticed + 1 },
      'Total Minutes': { number: current.totalMinutes + update.minutesPracticed },
      'Last Practiced': { date: { start: update.practicedAt ?? new Date().toISOString().split('T')[0] } },
      'Self Rating': { number: update.selfRating },
      // Only present when the tempo was changed mid-session — becomes next session's starting tempo
      ...(update.tempoBpm !== undefined ? { 'Tempo (BPM)': { number: update.tempoBpm } } : {}),
    },
  });
}
