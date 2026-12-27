// Calling the app's API routes in tests, as the browser would.

import { NextRequest } from 'next/server';
import * as goalsRoute from '@/app/api/goals/route';
import * as briefRoute from '@/app/api/generate-brief/route';
import * as progressRoute from '@/app/api/patterns/progress/route';
import * as logRoute from '@/app/api/log-session/route';
import type { GoalProgress } from '@/lib/goals';

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(new URL(url, 'http://app.test'), { method, ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}) });

async function out(res: Response) {
  const j = await res.json();
  return { status: res.status, ...j };
}

export const goals = {
  list: async (): Promise<{ status: number; goals: (GoalProgress & { nextStep?: string; progressText?: string })[]; focusId: string | null; migrated: boolean }> =>
    out(await goalsRoute.GET(req('/api/goals'))),
  add: async (body: object) => out(await goalsRoute.POST(req('/api/goals', 'POST', body))),
  patch: async (body: object) => out(await goalsRoute.PATCH(req('/api/goals', 'PATCH', body))),
  remove: async (id: string) => out(await goalsRoute.DELETE(req('/api/goals', 'DELETE', { id }))),
};

export type PlanItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  part?: import('@/lib/sessionParts').SessionPart;
  tuneStep?: { rung: string; part: { startBar: number; endBar: number } | null };
  key?: string;
  lick?: import('@/lib/licks').LickCard;
  coach?: { itemId: string; conceptId: string; pattern: string; recap: string | null; newKeys: string[]; of?: { index: number; total: number }; bpm?: number };
};

export async function plan(goalId?: string, query = ''): Promise<{
  status: number;
  error?: string;
  items: PlanItem[];
  totalMinutes: number;
  weakestTopic?: string;
  goal?: { kind: string; title: string };
  focusLine?: { focus: string; slot: number; next: string | null; then: string | null } | null;
  coach?: { summary: string; decisions: { id: string; kind: string; goalId: string; part: string | null; label: string; reason: string }[] } | null;
}> {
  const q = [goalId ? `goal=${goalId}` : '', query].filter(Boolean).join('&');
  return out(await briefRoute.GET(req(`/api/generate-brief${q ? `?${q}` : ''}`)));
}

export const keyProgress = (body: object) => progressRoute.POST(req('/api/patterns/progress', 'POST', body)).then(out);

export const logSession = (body: object) => logRoute.POST(req('/api/log-session', 'POST', body)).then(out);

export const active = <T extends { status: string; position: number }>(list: T[]): T[] =>
  list.filter(g => g.status === 'active').sort((a, b) => a.position - b.position);
