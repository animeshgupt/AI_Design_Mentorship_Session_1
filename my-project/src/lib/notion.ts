import { Client } from '@notionhq/client';

export type PracticeLogEntry = {
  id: string;
  topic: string;
  timesPracticed: number;
  totalMinutes: number;
  lastPracticed: string;
  selfRating: number;
  notes: string;
};

export async function fetchRawNotionProperties(): Promise<Record<string, unknown>> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });
  const response = await notion.databases.query({
    database_id: process.env.NOTION_DATABASE_ID!,
    page_size: 1,
  });
  if (!response.results.length) return {};
  return (response.results[0] as any).properties;
}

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
    };
  });
}

export async function updatePracticeEntry(
  id: string,
  current: { timesPracticed: number; totalMinutes: number },
  update: { minutesPracticed: number; selfRating: number }
): Promise<void> {
  const notion = new Client({ auth: process.env.NOTION_API_KEY });

  await notion.pages.update({
    page_id: id,
    properties: {
      'Times Practiced': { number: current.timesPracticed + 1 },
      'Total Minutes': { number: current.totalMinutes + update.minutesPracticed },
      'Last Practiced': { date: { start: new Date().toISOString().split('T')[0] } },
      'Self Rating': { number: update.selfRating },
    },
  });
}
