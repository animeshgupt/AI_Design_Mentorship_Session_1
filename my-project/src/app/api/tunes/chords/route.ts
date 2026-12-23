import { NextRequest, NextResponse } from 'next/server';
import { askClaude } from '@/lib/spend';
import { badBars, barToHarte, type ChordSheet } from '@/lib/chordEntry';
import { CHORD_NOTE, findTune, readAdded, writeAdded } from '@/lib/tunesStore';
import { tunes as catalogTunes } from '@/lib/tunes';
import { player } from '@/lib/player';
import { withPlayer } from '@/lib/playerServer';

// Chords for a tune that has none (e.g. one added from YouTube).
// - { action: 'draft', tuneId }: the coach drafts the commonly played changes (concert) as a
//   sheet for you to review. Nothing is saved.
// - { action: 'save', tuneId, sheet, source }: saves your reviewed sheet — on the tune itself
//   for tunes you added, else as chords for that catalog tune — in data/tunes/added.json.

const beatsOf = (ts?: string | null) => Number((ts ?? '4/4').split('/')[0]) || 4;

export const POST = withPlayer(async (req: NextRequest) => {
  // Tunes are shared by everyone, so only the app's owner adds to them
  if (!player().isOwner) return NextResponse.json({ error: 'Only the owner can change the tunes.' }, { status: 403 });
  const body: { action?: string; tuneId?: string; sheet?: ChordSheet; source?: 'coach' | 'me' } = await req.json();
  const tune = body.tuneId ? await findTune(body.tuneId) : undefined;
  if (!tune) return NextResponse.json({ error: 'Unknown tune' }, { status: 404 });
  // Dataset chords are never replaced; tunes without them can be (re)entered
  if (catalogTunes.find(t => t.id === tune.id)?.chordChanges.length) {
    return NextResponse.json({ error: 'This tune already has chord changes from the dataset' }, { status: 400 });
  }

  if (body.action === 'draft') {
    try {
      const message = await askClaude('chords', client => client.messages.create({
        // Sonnet, not Haiku: in testing Haiku refused Blue Monk and invented changes for Recordame
        model: 'claude-sonnet-5-5',
        max_tokens: 1500,
        messages: [
          {
            role: 'user',
            content: `Give the chord changes most commonly played for the jazz tune "${tune.title}"${tune.composer ? ` by ${tune.composer}` : ''}${tune.concertKey ? `, in ${tune.concertKey}` : ''}, in CONCERT pitch, one chorus of the form.
Output ONLY JSON, no prose: {"sections":[{"label":"A","bars":["Cm7","Cm7","Fm7 Bb7", ...]}, ...]}
- One string per bar; two chords in a bar separated by a space.
- Plain lead-sheet symbols only: C, Cm, C7, Cmaj7, Cm7, C6, Cm6, Cm7b5, Cdim7, C7b9, C7#9, C7alt, C7sus4, C9, C13. No slash chords, no parentheses.
- If you don't know this tune's changes, output {"unknown":true}.`,
          },
        ],
      }));
      const raw = message.content.map(b => (b.type === 'text' ? b.text : '')).join('');
      const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
      if (json.unknown || !Array.isArray(json.sections)) {
        return NextResponse.json({ error: `The coach doesn't know the changes to ${tune.title}. Enter them from a lead sheet instead.` }, { status: 422 });
      }
      const sheet: ChordSheet = { bars: [], labels: [] };
      for (const sec of json.sections as { label?: string; bars?: unknown[] }[]) {
        if (!Array.isArray(sec.bars) || !sec.bars.length) continue;
        if (sec.label) sheet.labels.push({ bar: sheet.bars.length + 1, label: String(sec.label).slice(0, 12) });
        sheet.bars.push(...sec.bars.map(b => String(b).trim()));
      }
      if (!sheet.bars.length) throw new Error('The draft was empty');
      return NextResponse.json({ sheet, bad: badBars(sheet, beatsOf(tune.timeSignature)) });
    } catch (err) {
      return NextResponse.json({ error: `Couldn't draft the chords: ${(err as Error).message}` }, { status: 500 });
    }
  }

  if (body.action === 'save') {
    const sheet = body.sheet;
    if (!sheet?.bars?.length) return NextResponse.json({ error: 'No bars to save' }, { status: 400 });
    const beats = beatsOf(tune.timeSignature);
    const bad = badBars(sheet, beats);
    if (bad.length) return NextResponse.json({ error: `Can't read bar ${bad.join(', ')}`, bad }, { status: 400 });
    const chordChanges = sheet.bars.map(b => barToHarte(b, beats)!);
    const source = body.source === 'coach' ? 'coach' : 'me';
    try {
      const added = await readAdded();
      const own = added.tunes.find(t => t.id === tune.id);
      if (own) {
        own.chordChanges = chordChanges;
        own.bars = chordChanges.length;
        own.note = CHORD_NOTE[source];
      } else {
        added.changes = { ...added.changes, [tune.id]: { chordChanges, labels: sheet.labels ?? [], source } };
      }
      await writeAdded(added);
      return NextResponse.json({ saved: chordChanges.length });
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 500 });
    }
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
});
