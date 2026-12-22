import { NextRequest, NextResponse } from 'next/server';
import { addPracticeItem, archivePracticeItem, fetchPracticeLog, updatePracticeItem, type ItemFields } from '@/lib/notion';
import { getConcept, getPattern } from '@/lib/library';
import { MAX_BLOCK_MINUTES } from '@/lib/assignments';
import { withPlayer } from '@/lib/playerServer';

// Practice items (the Practice Log, in Supabase). GET all; POST { topic, ...fields } adds one;
// PATCH { id, ...fields } edits one; DELETE { id } archives it (kept, restorable).
// Fields: topic, notes, conceptId, pattern, source, tempoBpm, breakdown (see ItemFields). A breakdown
// comes from the Coach chat's card: your own practice, broken down by key.

const fail = (err: unknown) => NextResponse.json({ error: (err as Error).message }, { status: 500 });
const SOURCES = ['Me', 'Teacher', 'Coach'];

function check(f: ItemFields): string | null {
  if (f.topic !== undefined && !f.topic.trim()) return 'Give the item a name';
  if (f.conceptId && !getConcept(f.conceptId)) return 'Unknown concept';
  if (f.pattern && !getPattern(f.pattern)) return 'Unknown pattern';
  if (f.source && !SOURCES.includes(f.source)) return 'Unknown source';
  if (f.tempoBpm != null && !(f.tempoBpm >= 20 && f.tempoBpm <= 400)) return 'Tempo should be 20–400 BPM';
  if (f.breakdown != null) {
    const b = f.breakdown;
    if (!Array.isArray(b.keys) || !Array.isArray(b.howTo) || !(b.minutesPerKey >= 1 && b.minutesPerKey <= MAX_BLOCK_MINUTES)) return 'That breakdown looks incomplete';
  }
  return null;
}

const clean = (f: ItemFields): ItemFields => ({ ...f, topic: f.topic?.trim(), notes: f.notes?.trim() });

export const GET = withPlayer(async () => {
  try {
    const log = await fetchPracticeLog();
    return NextResponse.json({ log });
  } catch (err) {
    return fail(err);
  }
});

export const POST = withPlayer(async (req: NextRequest) => {
  const body: ItemFields = await req.json();
  // Teacher's work goes through the Coach chat (broken down by key, confirmed before saving)
  const bad =
    body.topic === undefined
      ? 'Give the item a name'
      : body.source === 'Teacher'
        ? "Add teacher's work in the Coach chat, so it's broken down by key"
        : check(body);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  try {
    const id = await addPracticeItem({ ...clean(body), topic: body.topic!.trim() });
    return NextResponse.json({ id });
  } catch (err) {
    return fail(err);
  }
});

export const PATCH = withPlayer(async (req: NextRequest) => {
  const { id, ...fields }: ItemFields & { id?: string } = await req.json();
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  const bad = check(fields);
  if (bad) return NextResponse.json({ error: bad }, { status: 400 });
  try {
    await updatePracticeItem(id, clean(fields));
    return NextResponse.json({ success: true });
  } catch (err) {
    return fail(err);
  }
});

export const DELETE = withPlayer(async (req: NextRequest) => {
  const { id }: { id?: string } = await req.json();
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  try {
    await archivePracticeItem(id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return fail(err);
  }
});
