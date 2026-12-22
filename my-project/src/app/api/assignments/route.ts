// Teacher's work. GET: the assignments with today's share. POST { text }: the coach's reading,
// not saved. POST { draft }: save what you confirmed. PATCH { id, status }. DELETE { id }.

import { NextRequest, NextResponse } from 'next/server';
import { interpretAssignment } from '@/lib/assignmentCoach';
import { deleteAssignment, fetchAssignments, insertAssignment, setAssignmentStatus } from '@/lib/assignmentStore';
import { normalizeDraft, playsOf, todayShare } from '@/lib/assignments';
import { fetchSessionLog } from '@/lib/sessionLog';
import { parseDateKey, userDay } from '@/lib/dates';
import { withPlayer } from '@/lib/playerServer';

const fail = (err: unknown, status = 500) => NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status });

export const GET = withPlayer(async (req: NextRequest) => {
  try {
    const today = parseDateKey(req.nextUrl.searchParams.get('today')) ?? userDay(req).today;
    const { configured, assignments } = await fetchAssignments();
    const { rows } = assignments.length ? await fetchSessionLog(120) : { rows: [] };
    return NextResponse.json({
      configured,
      today,
      assignments: assignments.map(a => ({ ...a, today: a.status === 'active' ? todayShare(a, playsOf(rows, a.id), today) : null })),
    });
  } catch (err) {
    return fail(err);
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  try {
    const body = await req.json();
    const today = parseDateKey(body.today) ?? userDay(req).today;
    if (body.draft) {
      // Checked again: what's saved is exactly what the rules allow
      const draft = normalizeDraft(body.draft, String(body.draft.raw ?? ''), today, { concertKeys: true });
      return NextResponse.json({ assignment: await insertAssignment(draft) });
    }
    if (typeof body.text !== 'string' || !body.text.trim()) return fail(new Error('Type what your teacher assigned first.'), 400);
    return NextResponse.json({ draft: await interpretAssignment(body.text, today) });
  } catch (err) {
    return fail(err);
  }
});

export const PATCH = withPlayer(async (req: NextRequest) => {
  try {
    const { id, status } = await req.json();
    if (typeof id !== 'string' || (status !== 'active' && status !== 'done')) return fail(new Error('Bad request'), 400);
    await setAssignmentStatus(id, status);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
});

export const DELETE = withPlayer(async (req: NextRequest) => {
  try {
    const { id } = await req.json();
    if (typeof id !== 'string') return fail(new Error('Bad request'), 400);
    await deleteAssignment(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
});
