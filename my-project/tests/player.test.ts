// Several people, each with their own saxophone, lesson and monthly coach budget.

import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NextRequest } from 'next/server';
import { coach, endTurn, model, practiceItem, resetAll, rows, signIn, toolUse } from './fakes';
import { plan } from './helpers';
import * as chatRoute from '@/app/api/chat/route';
import * as chordsRoute from '@/app/api/tunes/chords/route';
import * as profileRoute from '@/app/api/profile/route';
import * as weeklyRoute from '@/app/api/coach/weekly/route';
import { interpretAssignment, setAssignmentClient, type AssignmentClient } from '@/lib/assignmentCoach';
import { assignmentMidi, assignmentNotation, concertFromWritten, nextLesson } from '@/lib/assignments';
import { writtenChord } from '@/lib/chords';
import { chordTargets, scoreChordRun } from '@/lib/chordRun';
import { concertNameFor, generateNotation, notePosition, parseTechniqueItem, shownTitle, storedTitle, writtenKeyName } from '@/lib/notation';
import { CYCLE_4THS, keyOrder, patternLine, writtenNames } from '@/lib/patternCoach';
import { detectPitch, hzToMidi, pcOfName, writtenPcOf } from '@/lib/pitch';
import { expandBreakdowns } from '@/lib/itemBreakdown';
import { getConcept, library } from '@/lib/library';
import { leadSheet } from '@/lib/leadSheet';
import { lickSheet, licks } from '@/lib/licks';
import { horn, player, setPlayer, soundingMidi, type Player } from '@/lib/player';
import { asPlayer } from '@/lib/playerServer';
import { momentOf, reviewDue, runStart } from '@/lib/reviewSchedule';
import { costOf, monthOf, MONTHLY_CAP_USD } from '@/lib/spend';
import { routineLogEntry } from '@/lib/routine';
import { chordTools } from '@/lib/tuneLadder';
import { tunes, writtenKey } from '@/lib/tunes';

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const ALTO: Player = { name: 'Ana', isOwner: false, instrument: 'alto', lessonDay: 4, lessonTime: '17:00', timeZone: 'America/Chicago' };
const TENOR: Player = { ...ALTO, name: 'Theo', instrument: 'tenor' };
const as = <T>(p: Player, f: () => T): T => {
  setPlayer(p);
  try {
    return f();
  } finally {
    setPlayer(null);
  }
};

beforeEach(() => {
  resetAll();
  setAssignmentClient(null);
});

// ─── Tenor ────────────────────────────────────────────────────────────────────

test('T1 · keys: tenor reads a whole step above concert, alto a major 6th', () => {
  const expected: Record<string, string> = { C: 'D', F: 'G', Bb: 'C', Eb: 'F', Ab: 'Bb', Db: 'Eb', Gb: 'Ab', B: 'Db', E: 'F#', A: 'B', D: 'E', G: 'A' };
  as(TENOR, () => {
    for (const [concert, written] of Object.entries(expected)) {
      assert.equal(writtenKeyName(concert), written);
      assert.equal(concertFromWritten(written), concert, `${written} and back`);
    }
    assert.equal(writtenKey('Bb major'), 'C major');
    assert.equal(writtenKey('C minor'), 'D minor');
    assert.equal(concertNameFor('C'), 'Bb');
    assert.equal(writtenChord('Bb:min7')?.symbol, 'Cm7');
    assert.deepEqual(writtenChord('C:maj7')?.tones, ['D', 'F#', 'A', 'C#']);
  });
  as(ALTO, () => {
    assert.equal(writtenKey('Bb major'), 'G major');
    assert.equal(writtenChord('Bb:min7')?.symbol, 'Gm7', 'not the tenor chord remembered from before');
  });
});

test('T2 · both horns learn the same written keys in the same order', () => {
  const [alto, tenor] = [ALTO, TENOR].map(p => as(p, () => ({ concert: keyOrder(), written: writtenNames(keyOrder()) })));
  assert.deepEqual(tenor.written, alto.written);
  assert.deepEqual([...tenor.concert].sort(), [...CYCLE_4THS].sort());
  assert.notDeepEqual(tenor.concert, alto.concert);
});

test('T3 · what the staff shows is what sounds, a major 9th lower on tenor', () => {
  as(TENOR, () => {
    // Written middle C on tenor sounds Bb2 (MIDI 46)
    assert.equal(soundingMidi(48), 46);
    for (const key of CYCLE_4THS) {
      const p = patternLine('major', 'thirds', key)!;
      const written = p.notation.lines.flatMap(l => l.notes).map(n => notePosition(n).absolute + 12);
      assert.deepEqual(p.midi, written.map(m => m - 14), key);
      assert.ok(Math.min(...written) >= 58 && Math.max(...written) <= 91, `${key} stays on the horn`);
      assert.equal(p.midi[0] % 12, [0, 5, 10, 3, 8, 1, 6, 11, 4, 9, 2, 7][CYCLE_4THS.indexOf(key)], 'it starts on the concert key');
      const a = assignmentNotation('1 b3 5 b7', key)!;
      assert.equal(assignmentMidi(a)[0] % 12, p.midi[0] % 12);
    }
    const scale = generateNotation(parseTechniqueItem('Major scale – Bb')!);
    assert.match(scale.writtenLabel, /^C major/);
  });
});

test('T4 · every note a pattern plays has a recording near it', () => {
  for (const p of [ALTO, TENOR]) {
    as(p, () => {
      const { low, high, folder } = horn().samples;
      const files = new Set(fs.readdirSync(path.join(src, '../public/sounds', folder)));
      for (let m = low; m <= high; m++) assert.ok(files.has(`${m}.mp3`), `${folder}/${m}`);
      for (const key of CYCLE_4THS) for (const m of patternLine('major', 'straight', key)!.midi) assert.ok(m >= low && m <= high, `${p.instrument} ${m}`);
    });
  }
});

test('T5 · the mic names a tenor player\'s notes, down to low Bb', () => {
  const rate = 44_100;
  const wave = (midi: number) => Float32Array.from({ length: 2048 }, (_, i) => [0.3, 0.5, 0.3].reduce((s, a, h) => s + a * Math.sin((2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) * (h + 1) * i) / rate), 0));
  as(TENOR, () => {
    for (let written = 58; written <= 89; written++) {
      const hz = detectPitch(wave(written - 14), rate);
      assert.ok(hz, `written ${written} is heard`);
      assert.equal(Math.round(hzToMidi(hz!)), written - 14);
      assert.equal(writtenPcOf(hzToMidi(hz!)), written % 12);
    }
  });
});

test('T6 · scoring: the same sound is right on one horn and wrong on the other', () => {
  const heard = [{ midi: 60, at: 0.1 }]; // concert C: the root of a concert C chord on any horn
  for (const p of [ALTO, TENOR]) {
    as(p, () => assert.equal(scoreChordRun(chordTargets([{ tools: chordTools(['C:maj7']) }], 'roots', 4), heard, 120).right, 1, p.instrument));
  }
  const altoTargets = as(ALTO, () => chordTargets([{ tools: chordTools(['C:maj7']) }], 'roots', 4));
  assert.equal(as(TENOR, () => scoreChordRun(altoTargets, heard, 120).right), 0);
});

test('T9 · every tune and lick: a tenor part is the alto part a 4th up, on the horn, and names no other horn', () => {
  const parts = () => {
    const pcs = (s: ReturnType<typeof leadSheet>) =>
      [...(s?.pickup ? [s.pickup] : []), ...(s?.bars ?? [])].flatMap(b => b.notes).map(n => n.note && notePosition(n.note).absolute);
    return [
      ...tunes.map(t => ({ id: t.id, notes: pcs(leadSheet(t, null)), chords: t.chordChanges.join(' ').split(/\s+/).map(c => pcOfName(writtenChord(c)?.tones[0] ?? '')) })),
      ...licks.flatMap(l => CYCLE_4THS.map(k => ({ id: `${l.id} ${k}`, notes: pcs(lickSheet(l, k)), chords: [] }))),
    ];
  };
  const [alto, tenor] = [as(ALTO, parts), as(TENOR, parts)];
  const fourthUp = (pc: number | null) => (pc === null ? null : (pc + 5) % 12);
  alto.forEach((a, i) => {
    const t = tenor[i];
    assert.deepEqual(t.chords, a.chords.map(fourthUp), a.id);
    assert.deepEqual(t.notes.map(n => n && n % 12), a.notes.map(n => (n === null ? null : fourthUp(n % 12))), a.id);
    for (const n of t.notes) assert.ok(n === null || (n >= 46 && n <= 77), `${a.id} stays between low Bb and high F`);
  });
  for (const p of [ALTO, TENOR]) as(p, () => assert.ok(getConcept(horn().reads.interval) && horn().reads.note.startsWith(horn().name)));
  assert.doesNotMatch(JSON.stringify(library.concepts), /\b(alto|tenor)\b/i);
});

test('T7 · two requests at once keep their own horn', async () => {
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  const key = async (p: Player, ms: number) => asPlayer(p, async () => (await wait(ms), [player().name, writtenKeyName('C')]));
  assert.deepEqual(await Promise.all([key(ALTO, 10), key(TENOR, 1), key(ALTO, 1), key(TENOR, 10)]), [['Ana', 'A'], ['Theo', 'D'], ['Ana', 'A'], ['Theo', 'D']]);
});

test('T8 · Claude is told whose teacher it is, and their horn', async () => {
  let system = '';
  setAssignmentClient({
    beta: {
      messages: {
        create: async (p: { system: unknown; model: string }) => {
          system = String(p.system);
          const input = { title: 'x', understood: 'y', formula: '1 3 5', shape: 'upDown', allKeys: false, keys: ['C'], split: 'spread', minutesPerKey: 3, howTo: [], due: '', question: '' };
          return { model: p.model, stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'record_assignment', input }] };
        },
      },
    },
  } as unknown as AssignmentClient);
  const draft = await asPlayer(TENOR, () => interpretAssignment('1 3 5 in C', '2026-12-22'));
  assert.match(system, /Theo, who plays tenor saxophone/);
  assert.deepEqual(draft.keys, ['Bb'], 'their written C is concert Bb');
  assert.equal(draft.due, '2026-12-24');
});

// ─── Every route knows who's asking ───────────────────────────────────────────

const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap(f => (f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]));

test("P1 · a route that uses the player's horn or lesson is wrapped in withPlayer", () => {
  const find = (from: string, spec: string) => {
    const base = spec.startsWith('@/') ? path.join(src, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
    return base && [`${base}.ts`, `${base}.tsx`].find(f => fs.existsSync(f));
  };
  const usesPlayer = (file: string, seen = new Set<string>()): boolean => {
    if (file === path.join(src, 'lib/player.ts')) return true;
    if (seen.has(file)) return false;
    seen.add(file);
    const imports = [...fs.readFileSync(file, 'utf8').matchAll(/^(?:import|export|\}) (?!type).*?from ['"](.+?)['"]/gm)].map(m => find(file, m[1]));
    return imports.some(f => f && usesPlayer(f, seen));
  };
  const routes = files(path.join(src, 'app/api')).filter(f => f.endsWith('route.ts'));
  const bare = routes.filter(f => usesPlayer(f) && /export async function (GET|POST|PUT|PATCH|DELETE)/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(path.join(src, 'app/api'), f));
  assert.deepEqual(bare, ['cron/weekly-review/route.ts'], 'the cron sets each player itself');
});

test('P2 · every call to Claude goes through the budget', () => {
  assert.deepEqual(
    files(src).filter(f => /\.tsx?$/.test(f) && /new Anthropic\(/.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(src, f)),
    ['lib/spend.ts']
  );
});

test('P3 · someone without a profile gets no answers yet', async () => {
  signIn({ instrument: null });
  assert.equal((await weeklyRoute.GET()).status, 403);
});

// ─── Profile ──────────────────────────────────────────────────────────────────

const put = (body: object) => profileRoute.PUT(new NextRequest('http://app.test/api/profile', { method: 'PUT', body: JSON.stringify(body) }));
const PROFILE = { name: ' Theo  B ', instrument: 'tenor', lessonDay: 2, lessonTime: '18:30', timeZone: 'America/New_York' };

test('P4 · saving a profile, with a lesson and without', async () => {
  signIn({ is_owner: false, instrument: null, lesson_day: null, lesson_time: null });
  assert.equal((await put({ ...PROFILE, is_owner: true, id: 'someone-else' })).status, 200);
  assert.deepEqual(rows('people')[0], { id: 'me', name: 'Theo B', is_owner: false, instrument: 'tenor', lesson_day: 2, lesson_time: '18:30', time_zone: 'America/New_York' });
  assert.equal((await put({ ...PROFILE, lessonDay: null })).status, 200);
  assert.equal(rows('people')[0].lesson_time, null, 'no lesson day, no lesson time');
});

test('P5 · a profile that makes no sense is refused with a reason', async () => {
  for (const bad of [{ name: ' ' }, { name: 'x'.repeat(41) }, { instrument: 'trumpet' }, { lessonDay: 7 }, { lessonDay: '2' }, { lessonTime: '25:00' }, { timeZone: 'Mars/Base' }, { timeZone: '' }]) {
    const res = await put({ ...PROFILE, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.ok((await res.json()).error);
  }
  assert.equal(rows('people')[0].name, 'Test Player');
});

test('P6 · teacher\'s work is due by your own next lesson', () => {
  assert.equal(as({ ...ALTO, lessonDay: 2 }, () => nextLesson('2026-12-22')), '2026-12-29', 'a lesson today counts as done');
  assert.equal(as({ ...ALTO, lessonDay: 6 }, () => nextLesson('2026-12-22')), '2026-12-26');
  assert.equal(as({ ...ALTO, lessonDay: null }, () => nextLesson('2026-12-22')), '2026-12-29', 'no lessons: a week');
});

// ─── The weekly review, before each lesson ────────────────────────────────────

test('W1 · a lesson time is the clock on their wall, summer and winter', () => {
  assert.equal(new Date(momentOf('2026-12-24', '17:00', 'America/Chicago')).toISOString(), '2026-12-24T23:00:00.000Z');
  assert.equal(new Date(momentOf('2026-07-02', '17:00', 'America/Chicago')).toISOString(), '2026-07-02T22:00:00.000Z');
  assert.equal(new Date(momentOf('2026-03-08', '09:00', 'America/New_York')).toISOString(), '2026-03-08T13:00:00.000Z');
  assert.equal(new Date(momentOf('2026-12-24', '00:15', 'Asia/Kolkata')).toISOString(), '2026-12-23T18:45:00.000Z');
});

test("W2 · every lesson gets exactly one review, ready at least before it starts and at most 20 hours early", () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(src, '../vercel.json'), 'utf8')) as { crons: { schedule: string }[] };
  const hours = vercel.crons.map(c => Number(/^0 (\d+) \* \* \*$/.exec(c.schedule)![1]));
  const from = Date.parse('2026-12-20T00:00:00Z');
  for (const timeZone of ['America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Asia/Kolkata']) {
    for (let lessonDay = 0; lessonDay < 7; lessonDay++) {
      for (let h = 0; h < 24; h++) {
        const lesson = { lessonDay, lessonTime: `${String(h).padStart(2, '0')}:30`, timeZone };
        // Late in the hour: Vercel may start any time within it
        const runs = Array.from({ length: 7 }, (_, d) => hours.map(x => from + (d * 24 + x) * 3_600_000 + 59 * 60_000)).flat().filter(now => reviewDue(lesson, now));
        assert.equal(runs.length, 1, JSON.stringify(lesson));
        const day = [0, 1].map(d => new Date(runs[0] + d * 86_400_000)).map(d => d.toLocaleDateString('en-CA', { timeZone })).find(d => new Date(`${d}T12:00:00Z`).getUTCDay() === lessonDay)!;
        const gap = (momentOf(day, lesson.lessonTime, timeZone) - runs[0]) / 3_600_000;
        assert.ok(gap > 0 && gap <= 20, `${JSON.stringify(lesson)}: ${gap} hours before`);
      }
    }
  }
});

test('W3 · the owner keeps the Thursday morning review; no lessons means Monday', () => {
  const at = (iso: string) => Date.parse(iso);
  assert.equal(reviewDue(ALTO, at('2026-12-24T15:20:00Z')), true);
  assert.equal(reviewDue(ALTO, at('2026-12-24T10:20:00Z')), false);
  assert.equal(new Date(runStart(at('2026-12-24T09:00:00Z'))).toISOString(), '2026-12-23T15:00:00.000Z');
  const none = { lessonDay: null, lessonTime: null, timeZone: 'America/Chicago' };
  assert.equal(reviewDue(none, at('2026-12-28T10:30:00Z')), true);
  assert.equal(reviewDue(none, at('2026-12-24T15:20:00Z')), false);
});

// ─── The monthly budget ───────────────────────────────────────────────────────

const spent = (cost_usd: number, created_at = new Date().toISOString()) => rows('coach_usage').push({ cost_usd, created_at });
const LAST_MONTH = () => new Date(Date.parse(monthOf(new Date(), 'America/Chicago').since) - 60_000).toISOString();

test('B1 · what an answer costs', () => {
  assert.equal(costOf({ model: 'claude-opus-5-5', usage: { input_tokens: 10_000, output_tokens: 1_000 } }), 0.06);
  assert.equal(costOf({ model: 'claude-haiku-4-5-20251001', usage: { input_tokens: 1_000_000, output_tokens: 0 } }), 1);
  assert.ok(costOf({ model: 'claude-something-new', usage: { input_tokens: 10_000, output_tokens: 1_000 } }) > 0.06, 'an unknown model counts as dear');
});

test('B2 · the month starts at midnight on the 1st where they live', () => {
  assert.deepEqual(monthOf(new Date('2027-01-01T03:00:00Z'), 'America/Chicago'), { since: '2026-12-01T06:00:00.000Z', nextLabel: 'January 1' });
  assert.equal(monthOf(new Date('2027-01-01T07:00:00Z'), 'America/Chicago').since, '2027-01-01T06:00:00.000Z');
  assert.equal(monthOf(new Date('2026-12-31T19:00:00Z'), 'Asia/Kolkata').since, '2026-12-31T18:30:00.000Z');
});

test('B3 · each answer is added up; under the cap the coach works', async () => {
  signIn({ is_owner: false });
  spent(100, LAST_MONTH());
  spent(MONTHLY_CAP_USD - 0.2);
  practiceItem({ topic: 'Long tones' });
  const p = (await plan()) as { status: number; planner?: string };
  assert.equal(p.status, 200);
  assert.equal(p.planner, 'haiku');
  const row = rows('coach_usage').at(-1)!;
  assert.equal(row.purpose, 'plan');
  assert.equal(row.cost_usd, 0.000006);
});

test('B4 · at the cap: no call to Claude, a plain plan, and it says when the coach is back', async () => {
  signIn({ is_owner: false });
  for (let i = 0; i < 1200; i++) spent(MONTHLY_CAP_USD / 1200); // more rows than one page
  practiceItem({ topic: 'Major scale', concepts: ['major'], rating: 2, times: 3, last: '2026-12-01' });
  practiceItem({ topic: 'Dorian', concepts: ['dorian'], rating: 4, times: 3, last: '2026-12-20' });
  const p = (await plan()) as { status: number; planner?: string; coachPaused?: string; items: { topic: string }[] };
  assert.equal(p.status, 200);
  assert.equal(model.calls + coach.calls, 0);
  assert.equal(p.planner, 'plain');
  assert.match(p.coachPaused!, /back on [A-Z][a-z]+ 1\./);
  assert.ok(p.items.some(i => i.topic === 'Major scale'));

  await assert.rejects(asPlayer(TENOR, () => interpretAssignment('1 3 5', '2026-12-22')), /used this month's coach/);
});

test('B5 · the cap stops the coach part way through a long think', async () => {
  signIn({ is_owner: false });
  spent(MONTHLY_CAP_USD - 0.16);
  coach.script = [{ ...toolUse(['get_quiz_weak_spots', {}]), usage: { input_tokens: 10_000, output_tokens: 1_000 } } as never, endTurn()];
  const res = await weeklyRoute.POST(new NextRequest('http://app.test/api/coach/weekly', { method: 'POST', body: '{}' }));
  assert.equal(res.status, 502);
  assert.equal(coach.calls, 1);
});

test("B6 · the owner isn't capped, but the cost is kept; only the owner changes the shared tunes", async () => {
  spent(50);
  practiceItem({ topic: 'Long tones' });
  assert.equal(((await plan()) as { planner?: string }).planner, 'haiku');
  assert.equal(rows('coach_usage').length, 2);
  signIn({ is_owner: false });
  assert.equal((await chordsRoute.POST(new NextRequest('http://app.test/api/tunes/chords', { method: 'POST', body: '{"action":"draft","tuneId":"autumn-leaves"}' }))).status, 403);
});

const chat = async () => {
  const res = await chatRoute.POST(new NextRequest('http://app.test/api/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'How long should I warm up?' }], log: [], plan: '' }) }));
  return (await res.text()).trim().split('\n').map(l => JSON.parse(l)).map(l => l.text ?? '').join('');
};

test('B7 · the chat adds up its cost too, and says so at the cap', async () => {
  signIn({ is_owner: false });
  const real = globalThis.fetch;
  const events = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-4-5-20251001', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Five minutes.' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 100 } },
    { type: 'message_stop' },
  ];
  globalThis.fetch = (async () => new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })) as typeof fetch;
  try {
    assert.equal(await chat(), 'Five minutes.');
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(rows('coach_usage').at(-1)!.cost_usd, 0.0025);
  spent(MONTHLY_CAP_USD);
  assert.match(await chat(), /^You've used this month's coach\./);
});

// ─── Titles ───────────────────────────────────────────────────────────────────

test('N1 · a tune item is titled in the written key, and an edited title goes back to the stored one', () => {
  const titles: [string, string, string][] = [
    ['E minor II–V–I – Autumn Leaves', 'C# minor II–V–I – Autumn Leaves', 'F# minor II–V–I – Autumn Leaves'],
    ['G major II–V–I – Autumn Leaves', 'E major II–V–I – Autumn Leaves', 'A major II–V–I – Autumn Leaves'],
    ['E aeolian scale – Autumn Leaves', 'C# aeolian scale – Autumn Leaves', 'F# aeolian scale – Autumn Leaves'],
    ['Bb blues scale', 'G blues scale', 'C blues scale'],
    ['Gb major scale', 'Eb major scale', 'Ab major scale'],
    ['E minor 7th arpeggio, up and down', 'C# minor 7th arpeggio, up and down', 'F# minor 7th arpeggio, up and down'],
    ['C dorian scale – Recordame', 'A dorian scale – Recordame', 'D dorian scale – Recordame'],
    ['D mixolydian scale (then G7, C7) – A Blues', 'B mixolydian scale (then E7, A7) – A Blues', 'E mixolydian scale (then A7, D7) – A Blues'],
  ];
  for (const [stored, alto, tenor] of titles) {
    for (const [p, shown] of [[ALTO, alto], [TENOR, tenor]] as const) {
      as(p, () => {
        assert.equal(shownTitle(stored), shown);
        assert.equal(storedTitle(shown), stored);
      });
    }
  }
  // Anything else is left as you wrote it
  for (const t of ['Blues licks in F', 'All major scales in 12 keys', 'Major · G', 'Guide tones (3rds and 7ths) through the changes – Autumn Leaves', 'Recap: Major, in 3rds, in D']) assert.equal(shownTitle(t), t);
});

test('N4 · something you add in the chat keeps the key you typed, on its own and as a session card', () => {
  for (const p of [ALTO, TENOR]) {
    as(p, () => {
      for (const root of ['D', 'Bb', 'F#', 'Gb', 'Db', 'C#', 'B']) {
        const typed = `${root} major scale`;
        const topic = storedTitle(typed);
        assert.equal(pcOfName(shownTitle(topic).split(' ')[0]), pcOfName(root), `${p.instrument}: ${typed}`);
        const breakdown = (keys: string[]) => ({ formula: '1 2 3 4 5 6 7', shape: 'upDown' as const, keys, minutesPerKey: 3, howTo: [], understood: typed });
        const card = (keys: string[]) => shownTitle((expandBreakdowns([{ notionId: 'i', minutes: 5 }], [{ ...routineLogEntry('i', topic), breakdown: breakdown(keys) }], [], '2026-12-28')[0] as { topic?: string }).topic!);
        const name = shownTitle(topic);
        const key = concertFromWritten(root)!;
        assert.equal(card([key]), `${name} · ${writtenKeyName(key)}`);
        assert.equal(card([]), name);
      }
    });
  }
});

test('N2 · aeolian, phrygian and lydian are written as themselves; a scale it does not know is not written', () => {
  const degrees = (topic: string) => {
    const notes = generateNotation(parseTechniqueItem(topic)!).lines[0].notes.map(n => notePosition(n).absolute);
    return notes.map(n => n - notes[0]);
  };
  assert.deepEqual(degrees('E aeolian scale – Autumn Leaves'), [0, 2, 3, 5, 7, 8, 10, 12]);
  assert.deepEqual(degrees('E phrygian scale'), [0, 1, 3, 5, 7, 8, 10, 12]);
  assert.deepEqual(degrees('F lydian scale'), [0, 2, 4, 6, 7, 9, 11, 12]);
  assert.deepEqual(degrees('G mixolydian scale'), [0, 2, 4, 5, 7, 9, 10, 12]);
  assert.equal(parseTechniqueItem('F lydian dominant scale'), null);
});

test('N3 · a title that names only a scale agrees with the notes under it', () => {
  for (const p of [ALTO, TENOR]) {
    as(p, () => {
      for (const root of CYCLE_4THS) {
        for (const scale of ['blues scale', 'major scale', 'dorian scale', 'harmonic minor scale', 'lydian scale']) {
          const written = generateNotation(parseTechniqueItem(`${root} ${scale}`)!).writtenLabel;
          assert.equal(shownTitle(`${root} ${scale}`).split(' ')[0], written.split(' ')[0], `${root} ${scale}`);
        }
      }
    });
  }
});
