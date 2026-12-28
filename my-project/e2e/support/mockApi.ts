// A fake backend for the browser. Every /api/* call the page makes is answered here from memory,
// so the tests never read or write the owner's real Notion, Supabase or Claude data, even when they run
// against a Vercel preview that is wired to the real services. Only /api/login is left alone: the
// login tests use the real server.
//
// Each test gets a fresh MockApi. Tests change what it returns (empty data, errors, slow answers)
// with `api.on(...)`, and read what the page sent from `api.calls`.

import type { Page, Route, Request } from '@playwright/test';
import { sampleBrief, sampleDraft, sampleGoal, sampleLog, sampleQuizCards, sampleTunes, todayKey } from './fixtures';
import type { PracticeLogEntry } from '@/lib/notion';
import type { GoalProgress } from '@/lib/goals';
import type { QuizCard } from '@/lib/quiz';

type Json = Record<string, unknown> | unknown[];
// body: JSON; stream: lines of newline-delimited JSON (the coach chat streams its answer that way)
export type Reply = { status?: number; body?: Json; stream?: Json[]; delayMs?: number; abort?: boolean };
export type Handler = (req: Request, body: any) => Reply | Promise<Reply>;
export type Call = { method: string; path: string; search: string; body: any };

export class MockApi {
  log: PracticeLogEntry[] = sampleLog();
  goals: GoalProgress[] = [sampleGoal()];
  sessions: { topic: string; minutesPracticed: number; selfRating: number; practicedAt: string }[] = [];
  dayTunes: Record<string, { title: string; covers: string[] }> = {};
  quizCards = sampleQuizCards();
  quizAnswers: { card: QuizCard; right: boolean }[] = []; // answered today, before the page opened
  quizDone = false;
  assignments: unknown[] = [];
  melodies: { startBar: number; notes: unknown[] }[] = []; // one tune's
  calls: Call[] = [];
  /** Calls no handler knew: a test fails on these, so a new API call can't slip by untested. */
  unknown: string[] = [];
  private overrides = new Map<string, Handler>();

  /** Replace the answer for "METHOD /api/path" (path without the query string). */
  on(route: string, handler: Handler | Reply) {
    this.overrides.set(route, typeof handler === 'function' ? handler : () => handler);
  }

  /** Back to the default answer. */
  off(route: string) {
    this.overrides.delete(route);
  }

  /** Every call made to "METHOD /api/path". */
  callsTo(route: string): Call[] {
    const [method, path] = route.split(' ');
    return this.calls.filter(c => c.method === method && c.path === path);
  }

  async install(page: Page, baseURL: string) {
    const origin = new URL(baseURL).origin;
    await page.route(url => url.origin === origin && url.pathname.startsWith('/api/'), route => this.handle(route));
    // Outside requests (YouTube thumbnails, album art, fonts) are cut off: tests stay offline and
    // fast, and a page that needs them to work shows up as a failure
    await page.route(url => url.origin !== origin && !['data:', 'blob:'].includes(url.protocol), route => route.abort());
  }

  private async handle(route: Route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.startsWith('/api/login')) return route.fallback();
    let body: any = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = req.postData();
    }
    const key = `${req.method()} ${url.pathname}`;
    this.calls.push({ method: req.method(), path: url.pathname, search: url.search, body });
    const handler = this.overrides.get(key) ?? this.defaults[key.replace(/(\/timings)\/[\w-]+$/, '$1')];
    if (!handler) {
      this.unknown.push(key);
      return route.fulfill({ status: 501, json: { error: `No mock for ${key}` } });
    }
    const reply = await handler(req, body);
    if (reply.delayMs) await new Promise(r => setTimeout(r, reply.delayMs));
    if (reply.abort) return route.abort('internetdisconnected');
    if (reply.stream) {
      return route.fulfill({ status: reply.status ?? 200, contentType: 'application/x-ndjson', body: reply.stream.map(l => JSON.stringify(l)).join('\n') + '\n' });
    }
    return route.fulfill({ status: reply.status ?? 200, json: reply.body ?? {} });
  }

  private sessionLogBody() {
    const practicedDates = [...new Set(this.sessions.map(s => s.practicedAt))];
    const dailyMinutes: Record<string, number> = {};
    for (const s of this.sessions) dailyMinutes[s.practicedAt] = (dailyMinutes[s.practicedAt] ?? 0) + s.minutesPracticed;
    const last = [...practicedDates].sort().pop();
    return {
      configured: true,
      practicedDates,
      recent: this.sessions.slice(0, 8),
      dailyMinutes,
      lastSession: this.sessions.filter(s => s.practicedAt === last),
      dayTunes: this.dayTunes,
      dayItems: Object.fromEntries(practicedDates.map(d => [d, this.sessions.filter(s => s.practicedAt === d).map(s => ({ topic: s.topic, minutes: s.minutesPracticed }))])),
    };
  }

  private defaults: Record<string, Handler> = {
    'GET /api/session-log': () => ({ body: this.sessionLogBody() }),
    'POST /api/session-log': (_req, body) => {
      for (const i of body.items) this.sessions.push({ topic: i.topic, minutesPracticed: i.minutesPracticed, selfRating: i.selfRating, practicedAt: body.practicedAt });
      return { body: { success: true, configured: true } };
    },
    'POST /api/log-session': () => ({ body: { success: true, advancedPatterns: [] } }),
    'GET /api/inventory': () => ({ body: { log: this.log } }),
    'POST /api/inventory': (_req, body) => {
      if (!body?.topic?.trim()) return { status: 400, body: { error: 'Give the item a name' } };
      const id = `item-${this.log.length + 1}`;
      this.log.push({ ...sampleLog()[0], id, topic: body.topic.trim(), timesPracticed: 0, totalMinutes: 0, lastPracticed: '', selfRating: 0, source: body.source ?? 'Me' });
      return { body: { id } };
    },
    'PATCH /api/inventory': (_req, body) => {
      if (body?.topic !== undefined && !String(body.topic).trim()) return { status: 400, body: { error: 'Give the item a name' } };
      this.log = this.log.map(e => (e.id === body.id ? { ...e, ...body } : e));
      return { body: { success: true } };
    },
    'DELETE /api/inventory': (_req, body) => {
      this.log = this.log.filter(e => e.id !== body.id);
      return { body: { success: true } };
    },
    // Asked for by every tune that's opened; none unless a test gives some
    'GET /api/tunes/timings': () => ({ status: 404, body: { error: 'No timings for this recording' } }),
    'GET /api/goals': () => ({ body: { configured: true, migrated: true, goals: this.goals, focusId: this.goals.find(g => g.status === 'active')?.id ?? null } }),
    'POST /api/goals': () => ({ body: { success: true } }),
    'PATCH /api/goals': () => ({ body: { success: true } }),
    'DELETE /api/goals': (_req, body) => {
      this.goals = this.goals.filter(g => g.id !== body?.id);
      return { body: { success: true } };
    },
    'GET /api/generate-brief': () => ({ body: sampleBrief(this.log) }),
    'GET /api/assignments': () => ({ body: { configured: true, today: todayKey(), assignments: this.assignments } }),
    // The latest weekly review (none in these tests: Today shows no review card)
    'GET /api/coach/weekly': () => ({ body: { review: null } }),
    'POST /api/assignments': (_req, body) => {
      if (body?.draft) {
        const assignment = { ...body.draft, id: `assignment-${this.assignments.length + 1}`, createdAt: new Date().toISOString(), status: 'active', today: null };
        this.assignments.push(assignment);
        return { body: { assignment } };
      }
      if (!body?.text?.trim()) return { status: 400, body: { error: 'Type what your teacher assigned first.' } };
      return { body: { draft: sampleDraft(body.text) } };
    },
    'PATCH /api/assignments': (_req, body) => {
      this.assignments = this.assignments.map(a => ((a as { id: string }).id === body.id ? { ...(a as object), ...body } : a));
      return { body: { success: true } };
    },
    'DELETE /api/assignments': (_req, body) => {
      this.assignments = this.assignments.filter(a => (a as { id: string }).id !== body.id);
      return { body: { success: true } };
    },
    'GET /api/quiz': req => {
      const q = new URL(req.url()).searchParams;
      const streak = { current: 0, best: 0, doneToday: this.quizDone };
      const daily = { configured: true, cards: this.quizDone ? [] : this.quizCards, answers: this.quizAnswers, answeredToday: this.quizAnswers.length, done: this.quizDone, streak };
      if (q.get('overview')) return { body: { ...daily, stats: [], weak: [] } };
      if (q.get('mode') === 'practice') return { body: { configured: true, cards: this.quizCards } };
      return { body: daily };
    },
    'POST /api/quiz': (_req, body) => {
      if (body?.finished) {
        this.quizDone = true;
        return { body: { saved: true, streak: { current: 1, best: 1, doneToday: true } } };
      }
      return { body: { saved: true } };
    },
    'GET /api/reading': () => ({ body: { best: null, runs: [] } }),
    'GET /api/tunes': () => ({ body: { tunes: sampleTunes() } }),
    'GET /api/tunes/progress': () => ({ body: { rows: [], configured: true } }),
    'GET /api/tunes/melody': () => ({ body: { melodies: this.melodies } }),
    'PUT /api/tunes/melody': (_req, body) => {
      this.melodies = [...this.melodies.filter(m => m.startBar !== body.startBar), { startBar: body.startBar, notes: body.notes }];
      return { body: { success: true } };
    },
    'DELETE /api/tunes/melody': (_req, body) => {
      this.melodies = this.melodies.filter(m => m.startBar !== body.startBar);
      return { body: { success: true } };
    },
    'GET /api/tunes/transcribe': () => ({ body: { available: false } }),
    'GET /api/tunes/prep': () => ({ body: { items: [] } }),
    'GET /api/patterns/progress': () => ({ body: { rows: [], configured: true } }),
    'POST /api/patterns/progress': () => ({ body: { configured: true, finished: null } }),
    'POST /api/coach/weekly': () => ({ body: { notes: [] } }),
    'POST /api/coach/override': () => ({ body: { success: true } }),
    'POST /api/chat': () => ({ stream: [{ type: 'text', text: 'Sounds good. ' }, { type: 'text', text: 'Keep the tempo slow and even.' }] }),
  };
}
