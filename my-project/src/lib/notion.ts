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
};

export async function fetchPracticeLog(): Promise<PracticeLogEntry[]> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  const response = await notion.databases.query({
    database_id: process.env.NOTION_DATABASE_ID!,
  });

  return response.results.map((page: any) => {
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
    };
  });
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
