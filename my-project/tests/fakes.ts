// In-memory stand-ins for everything outside the app, so tests never touch your real data:
// - Supabase: supabase.from() is replaced by a small fake of the query builder, over tables
//   held in memory (`db`). A table or column can be "missing" to test the pre-migration paths.
// - The Practice Log is the practice_items table, so it's in `db` too (see practiceItem()).
// - Claude and YouTube: global fetch is replaced by `globalFetch`. The fake model returns every
//   item id in its prompt, plus any `model.extraIds` (to check the app drops items it shouldn't plan).
// Any other network call throws.

import { supabase } from '@/lib/supabase';
import { setCoachClient, type CoachClient } from '@/lib/coach/agent';

type Row = Record<string, unknown>;
type Table = { rows: Row[]; pk: string[]; columns: Set<string>; defaults: () => Row };

let idSeq = 0;
export const uuid = () => `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`;

const schema: Record<string, { pk: string[]; columns: string[]; defaults: () => Row }> = {
  goals: {
    pk: ['id'],
    columns: [
      'id', 'title', 'topic_ids', 'target_date', 'created_at', 'kind', 'tune_id', 'concept_id', 'label', 'status',
      'position', 'finished_at', 'finish_pattern', 'new_keys', 'ramp_streak',
    ],
    defaults: () => ({ id: uuid(), created_at: new Date(Date.now() + idSeq).toISOString(), status: 'active', position: 0, finished_at: null, target_date: null, finish_pattern: null, new_keys: 2, ramp_streak: 0, label: '' }),
  },
  pattern_progress: {
    pk: ['item_id', 'pattern', 'written_key'],
    columns: ['item_id', 'pattern', 'written_key', 'best_bpm', 'reached_target', 'updated_at'],
    defaults: () => ({ best_bpm: 0, reached_target: false, updated_at: new Date().toISOString() }),
  },
  session_log: {
    pk: [],
    columns: ['notion_id', 'topic', 'minutes_practiced', 'self_rating', 'practiced_at', 'created_at', 'key', 'pattern', 'notes'],
    defaults: () => ({ created_at: new Date().toISOString() }),
  },
  practice_items: {
    pk: ['notion_id'],
    columns: [
      'notion_id', 'topic', 'last_rating', 'last_practiced', 'times_practiced', 'total_minutes', 'updated_at', 'notes',
      'sheet_music_url', 'time_signature', 'subdivision', 'tempo_bpm', 'concepts', 'pattern', 'source', 'tune', 'created_at', 'archived_at', 'breakdown',
    ],
    defaults: () => ({
      notes: '', sheet_music_url: '', time_signature: '', subdivision: '', tempo_bpm: null, concepts: [], pattern: '', source: '', tune: '',
      times_practiced: 0, total_minutes: 0, last_rating: 0, last_practiced: null,
      created_at: new Date(Date.UTC(2026, 0, 1) + ++itemSeq * 1000).toISOString(), archived_at: null, breakdown: null,
    }),
  },
  tune_progress: {
    pk: ['tune_id', 'start_bar', 'end_bar', 'rung'],
    columns: ['tune_id', 'start_bar', 'end_bar', 'rung', 'completed_at'],
    defaults: () => ({ completed_at: new Date().toISOString() }),
  },
  tune_melodies: {
    pk: ['youtube_id', 'start_bar'],
    columns: ['youtube_id', 'start_bar', 'tune_id', 'notes', 'created_at', 'updated_at'],
    defaults: () => ({ created_at: new Date().toISOString(), updated_at: new Date().toISOString() }),
  },
  tune_segments: { pk: [], columns: ['tune_id', 'start_bar', 'end_bar', 'learned_at'], defaults: () => ({}) },
  quiz_cards: {
    pk: ['card_key'],
    columns: ['id', 'card_key', 'kind', 'due_on', 'interval_days', 'ease', 'last_result', 'reps', 'lapses', 'introduced_on', 'last_seen_on'],
    defaults: () => ({ id: uuid(), interval_days: 0, ease: 2.5, reps: 0, lapses: 0 }),
  },
  quiz_days: {
    pk: ['day'],
    columns: ['day', 'cards', 'correct', 'completed_at'],
    defaults: () => ({ cards: 0, correct: 0, completed_at: new Date().toISOString() }),
  },
  assignments: {
    pk: ['id'],
    columns: ['id', 'created_at', 'raw', 'title', 'understood', 'formula', 'shape', 'keys', 'split', 'minutes_per_key', 'how_to', 'due', 'question', 'status'],
    defaults: () => ({ id: uuid(), created_at: new Date().toISOString(), shape: 'upDown', keys: [], split: 'spread', minutes_per_key: 3, how_to: [], question: null, status: 'active' }),
  },
  reading_runs: {
    pk: ['id'],
    columns: ['id', 'day', 'notes', 'correct', 'median_ms', 'mode', 'created_at'],
    defaults: () => ({ id: uuid(), mode: 'tap', created_at: new Date().toISOString() }),
  },
  weekly_reviews: {
    pk: ['id'],
    columns: ['id', 'created_at', 'source', 'summary', 'proposals'],
    defaults: () => ({ id: uuid(), created_at: new Date().toISOString(), source: 'auto', summary: '', proposals: [] }),
  },
  people: {
    pk: ['id'],
    columns: ['id', 'name', 'is_owner', 'instrument', 'lesson_day', 'lesson_time', 'time_zone'],
    defaults: () => ({}),
  },
  coach_usage: {
    pk: ['id'],
    columns: ['id', 'created_at', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd'],
    defaults: () => ({ id: uuid(), created_at: new Date().toISOString() }),
  },
  coach_decisions: {
    pk: ['id'],
    columns: ['id', 'created_at', 'point', 'goal_id', 'kind', 'payload', 'reason', 'status'],
    defaults: () => ({ id: uuid(), created_at: new Date().toISOString(), status: 'applied', payload: {} }),
  },
};

export const db: Record<string, Table | undefined> = {};

/** Fresh tables. `missing`: tables that don't exist; `dropColumns`: columns not migrated yet. */
export function resetDb(opts: { missing?: string[]; dropColumns?: Record<string, string[]> } = {}) {
  for (const k of Object.keys(db)) delete db[k];
  for (const [name, t] of Object.entries(schema)) {
    if (opts.missing?.includes(name)) continue;
    const drop = new Set(opts.dropColumns?.[name] ?? []);
    db[name] = { rows: [], pk: t.pk, columns: new Set(t.columns.filter(c => !drop.has(c))), defaults: t.defaults };
  }
  signIn();
}

/** Who the app's routes see as signed in. By default the owner, on alto, with a Thursday lesson. */
export function signIn(over: Row = {}) {
  if (!db.people) return;
  db.people.rows = [{ id: 'me', name: 'Test Player', is_owner: true, instrument: 'alto', lesson_day: 4, lesson_time: '17:00:00', time_zone: 'America/Chicago', ...over }];
}

export function rows(table: string): Row[] {
  return db[table]?.rows ?? [];
}

const err = (code: string, message: string) => ({ data: null, error: { code, message } });

class Query implements PromiseLike<{ data: unknown; error: unknown }> {
  private op: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private cols = '*';
  private filters: ((r: Row) => boolean)[] = [];
  private orders: [string, boolean][] = [];
  private limitN: number | null = null;
  private rangeOf: [number, number] | null = null;
  private payload: Row[] | Row | null = null;
  private returning = false;
  private one = false;
  private badColumn: string | null = null;

  constructor(private table: string) {}

  select(cols = '*') {
    if (this.op === 'select') this.cols = cols;
    else this.returning = true;
    return this;
  }
  insert(p: Row | Row[]) {
    this.op = 'insert';
    this.payload = p;
    return this;
  }
  upsert(p: Row | Row[]) {
    this.op = 'upsert';
    this.payload = p;
    return this;
  }
  update(p: Row) {
    this.op = 'update';
    this.payload = p;
    return this;
  }
  delete() {
    this.op = 'delete';
    return this;
  }
  private col(c: string) {
    if (!db[this.table]?.columns.has(c)) this.badColumn = c;
  }
  eq(c: string, v: unknown) {
    this.col(c);
    this.filters.push(r => r[c] === v);
    return this;
  }
  gte(c: string, v: string | number) {
    this.col(c);
    this.filters.push(r => (r[c] as string | number) >= v);
    return this;
  }
  match(o: Row) {
    for (const [c, v] of Object.entries(o)) this.eq(c, v);
    return this;
  }
  order(c: string, o: { ascending?: boolean } = {}) {
    this.orders.push([c, o.ascending !== false]);
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  range(from: number, to: number) {
    this.rangeOf = [from, to];
    return this;
  }
  single() {
    this.one = true;
    return this;
  }
  maybeSingle() {
    return this.single();
  }

  private run(): { data: unknown; error: unknown } {
    const t = db[this.table];
    if (!t) return err('PGRST205', `Could not find the table 'public.${this.table}' in the schema cache`);
    if (this.badColumn) return err('42703', `column ${this.table}.${this.badColumn} does not exist`);
    if (this.op === 'select' && this.cols !== '*') {
      for (const c of this.cols.split(',').map(s => s.trim())) if (!t.columns.has(c)) return err('42703', `column ${this.table}.${c} does not exist`);
    }
    const payload = Array.isArray(this.payload) ? this.payload : this.payload ? [this.payload] : [];
    for (const p of payload) {
      for (const c of Object.keys(p)) if (!t.columns.has(c)) return err('PGRST204', `Could not find the '${c}' column of '${this.table}' in the schema cache`);
    }
    const match = (r: Row) => this.filters.every(f => f(r));
    let out: Row[] = [];
    if (this.op === 'insert' || this.op === 'upsert') {
      for (const p of payload) {
        const row = { ...t.defaults(), ...p };
        for (const c of Object.keys(row)) if (!t.columns.has(c)) delete row[c];
        const same = t.pk.length ? t.rows.find(r => t.pk.every(k => r[k] === row[k])) : undefined;
        if (same && this.op === 'upsert') Object.assign(same, p);
        else if (same) return err('23505', 'duplicate key');
        else t.rows.push(row);
        out.push(same ?? row);
      }
    } else if (this.op === 'update') {
      out = t.rows.filter(match);
      for (const r of out) Object.assign(r, this.payload);
    } else if (this.op === 'delete') {
      out = t.rows.filter(match);
      t.rows = t.rows.filter(r => !match(r));
    } else {
      out = t.rows.filter(match).map(r => ({ ...r }));
      for (const [c, asc] of [...this.orders].reverse()) {
        out.sort((a, b) => (String(a[c] ?? '') < String(b[c] ?? '') ? -1 : String(a[c] ?? '') > String(b[c] ?? '') ? 1 : 0) * (asc ? 1 : -1));
      }
      if (this.rangeOf) out = out.slice(this.rangeOf[0], this.rangeOf[1] + 1);
      if (this.limitN !== null) out = out.slice(0, this.limitN);
    }
    const data = this.op === 'select' || this.returning ? out.map(r => ({ ...r })) : null;
    return { data: this.one ? (data?.[0] ?? null) : data, error: null };
  }

  then<A, B>(onOk?: (v: { data: unknown; error: unknown }) => A | PromiseLike<A>, onErr?: (e: unknown) => B | PromiseLike<B>) {
    return Promise.resolve(this.run()).then(onOk, onErr);
  }
}

// ─── The Practice Log (practice_items) ────────────────────────────────────────

let itemSeq = 0;

/** A Practice Log item, as practice_items stores it. Returns its id. */
export function practiceItem(f: {
  id?: string;
  topic: string;
  concepts?: string[];
  pattern?: string;
  source?: string;
  tune?: string; // "for:<ref>" or a tune id
  rating?: number;
  times?: number;
  last?: string;
}): string {
  const id = f.id ?? uuid();
  db.practice_items!.rows.push({
    ...schema.practice_items.defaults(),
    notion_id: id,
    topic: f.topic,
    times_practiced: f.times ?? 0,
    total_minutes: (f.times ?? 0) * 10,
    last_rating: f.rating ?? 0,
    last_practiced: f.last ?? null,
    concepts: f.concepts ?? [],
    pattern: f.pattern ?? '',
    source: f.source ?? '',
    tune: f.tune ?? '',
  });
  return id;
}

/** Every item row, archived ones too. */
export const items = () => rows('practice_items');
export const itemById = (id: string) => items().find(r => r.notion_id === id);
/** The first item whose tune field contains `part` (e.g. "for:skill:major"). */
export const itemByTune = (part: string) => items().find(r => String(r.tune ?? '').includes(part));
export const itemIdByTune = (part: string) => String(itemByTune(part)!.notion_id);
export const itemByTopic = (topic: string) => items().find(r => r.topic === topic);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// ─── Claude and YouTube ───────────────────────────────────────────────────────

export const model = { extraIds: [] as string[], calls: 0, lastPrompt: '' };

export async function globalFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  if (url.startsWith('https://api.anthropic.com/')) {
    model.calls++;
    const body = JSON.parse(String(init?.body ?? (input as Request).body ?? '{}'));
    const prompt: string = body.messages?.[0]?.content ?? '';
    model.lastPrompt = prompt;
    const lines = [...prompt.matchAll(/^- id: (\S+) \| topic: (.*?) \| /gm)];
    const items = [...lines.map(m => ({ id: m[1], topic: m[2] })), ...model.extraIds.map(id => ({ id, topic: `extra ${id}` }))].map(x => ({
      notionId: x.id,
      topic: x.topic,
      minutes: 6,
      why: 'Because.',
      isTechnique: true,
      variation: 'Slowly.',
      key: 'C',
    }));
    const text = JSON.stringify({ items, totalMinutes: items.length * 6, weakestTopic: items[0]?.topic ?? '' });
    return json({
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  }
  if (url.startsWith('https://www.googleapis.com/youtube/')) return json({ items: [] });
  // Scheduled work asks who has an account, with a client of its own
  if (url.startsWith('http://supabase.test/rest/v1/people?select=')) return json(rows('people'));
  throw new Error(`Unexpected network call in a test: ${url}`);
}

// ─── The adaptive coach's model ───────────────────────────────────────────────
// Scripted replies, one per request: tool calls, a closing line, a refusal… With no script left
// the coach says it has nothing to change (so the usual plan stands).

type Reply = { stop_reason: string; content: unknown[] };
export const coach = { calls: 0, script: [] as Reply[], requests: [] as Record<string, unknown>[] };
let toolSeq = 0;
export const toolUse = (...calls: [string, Record<string, unknown>][]): Reply => ({
  stop_reason: 'tool_use',
  content: [{ type: 'thinking', thinking: '', signature: 'sig' }, ...calls.map(([name, input]) => ({ type: 'tool_use', id: `toolu_${++toolSeq}`, name, input }))],
});
export const endTurn = (text = 'The usual plan is right today.'): Reply => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
export const refusal = (): Reply => ({ stop_reason: 'refusal', content: [] });
export const maxTokens = (): Reply => ({ stop_reason: 'max_tokens', content: [{ type: 'text', text: 'Let me th' }] });

const fakeCoach: CoachClient = {
  beta: {
    messages: {
      create: async params => {
        coach.calls++;
        coach.requests.push(JSON.parse(JSON.stringify(params)));
        const r = coach.script.shift() ?? endTurn();
        return { id: `msg_${coach.calls}`, type: 'message', role: 'assistant', model: params.model, usage: { input_tokens: 1, output_tokens: 1 }, ...r } as never;
      },
    },
  },
};

export function installFakes() {
  (supabase as unknown as { from: (t: string) => Query }).from = (t: string) => new Query(t);
  globalThis.fetch = globalFetch as typeof fetch;
  setCoachClient(fakeCoach);
}

/** Everything back to empty: tables, the fake model. */
export function resetAll(opts: Parameters<typeof resetDb>[0] = {}) {
  resetDb(opts);
  model.extraIds = [];
  model.calls = 0;
  coach.calls = 0;
  coach.script = [];
  coach.requests = [];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** An ISO time at local noon, n days ago. */
export const isoDaysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
};

/** Past sessions in session_log: `n` days, one row each (drives the goal rotation). */
export function pastSessions(n: number) {
  for (let i = 1; i <= n; i++) {
    db.session_log!.rows.push({ notion_id: 'routine:long-tones', topic: 'Long tones', minutes_practiced: 5, self_rating: 3, practiced_at: daysAgo(i + 30), created_at: isoDaysAgo(i + 30), key: null, pattern: null });
  }
}
