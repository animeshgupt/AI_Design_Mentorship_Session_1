import { NextRequest, NextResponse } from 'next/server';
import { askClaude } from '@/lib/spend';
import { allTunes, normalizeTitle, readAdded, writeAdded } from '@/lib/tunesStore';
import type { Recording, Tune } from '@/lib/tunes';
import { findStudioVersion, isTopicChannel, looksLive } from '@/lib/studioRecording';
import { player } from '@/lib/player';
import { withPlayer } from '@/lib/playerServer';

// "Add from YouTube" in the Tunes tab.
//   POST { action: 'lookup', url, asNew? } → the video's title/channel, and either the catalog
//        tune it matches or the coach's guesses for a new tune (asNew skips the match).
//        Unless the video is a label's studio upload, it also looks for the studio recording
//        (`studio`) and says whether this one looks live (`live`), so you can use that instead.
//   POST { action: 'save', videoId, …, tuneId | tune } → attaches the video to a tune, or
//        creates the new tune, in data/tunes/added.json. Returns { tuneId }.

type Video = { id: string; title: string; channel: string };
export type TuneGuess = {
  title: string;
  composer: string;
  artist: string;
  concertKey: string; // "Bb major" / "" when unknown
  feel: string;
  timeSignature: string;
  live: boolean; // a live take (or a cover, lesson): its key and form may differ from the studio one
};

function videoIdOf(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  try {
    const url = new URL(s);
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') return url.pathname.slice(1, 12) || null;
    if (host !== 'youtube.com') return null;
    const v = url.searchParams.get('v') ?? /^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(url.pathname)?.[1];
    return v && /^[\w-]{11}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

async function fetchVideo(id: string): Promise<Video | null> {
  const res = await fetch(
    `https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' })}`
  );
  if (!res.ok) return null;
  const j = await res.json();
  return { id, title: j.title ?? '', channel: j.author_name ?? '' };
}

// The catalog tune whose title appears in the video title (longest title wins, so
// "Body and Soul" beats "Soul").
function matchTune(video: Video, tunes: Tune[]): Tune | undefined {
  const hay = ` ${normalizeTitle(video.title)} `;
  return tunes
    .filter(t => normalizeTitle(t.title).length >= 3 && hay.includes(` ${normalizeTitle(t.title)} `))
    .sort((a, b) => b.title.length - a.title.length)[0];
}

const KEY_RE = /^[A-G][#b]? (major|minor)$/;

async function guessTune(video: Video): Promise<TuneGuess> {
  const message = await askClaude('youtube', client => client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 300,
    messages: [
      {
        role: 'user',
        content: `A YouTube video of a jazz performance has this title and channel.
Title: ${video.title}
Channel: ${video.channel}

Identify the tune and this recording. Reply with JSON only, no prose:
{"title": tune title only (no artist, album or "live at"), "composer": composer(s) or "", "artist": the leader of this performance or "", "live": true if this is a live performance, a cover, a lesson or a play-along rather than a studio album track, "concertKey": the concert key of THIS artist's recording as "Bb major" / "C minor", "feel": one of "SWING", "LATIN", "BOSSA", "BALLAD", "FUNK", "WALTZ" or "", "timeSignature": e.g. "4/4" or ""}
Rules:
- The player learns the melody from this recording, so key, feel and time signature must be this artist's version, not the tune's usual one. Many recordings are in a different key from the lead sheet.
- Give a value only if you know this artist's recording of it (for a live take, their studio recording of the tune). If you only know the tune's usual key, leave concertKey "".
- These are guesses the player will check, so leave a field "" rather than invent it.`,
      },
    ],
  }));
  const raw = message.content[0]?.type === 'text' ? message.content[0].text : '{}';
  const j = JSON.parse(raw.replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '').trim());
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return {
    title: str(j.title) || video.title,
    composer: str(j.composer),
    artist: str(j.artist) || video.channel.replace(/ - Topic$/, ''),
    concertKey: KEY_RE.test(str(j.concertKey)) ? str(j.concertKey) : '',
    feel: str(j.feel).toUpperCase(),
    timeSignature: /^\d+\/\d+$/.test(str(j.timeSignature)) ? str(j.timeSignature) : '',
    live: j.live === true || looksLive(video),
  };
}

// An album cover from iTunes for artist + title; none if the artist doesn't match.
async function itunesCover(artist: string, title: string) {
  if (!artist) return undefined;
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?${new URLSearchParams({ term: `${artist} ${title}`, entity: 'song', limit: '10' })}`
    );
    if (!res.ok) return undefined;
    const { results = [] } = await res.json();
    const want = normalizeTitle(artist).split(' ').at(-1) ?? '';
    const hit = results.find(
      (r: { artistName: string; trackName: string }) =>
        normalizeTitle(r.artistName).includes(want) && normalizeTitle(r.trackName).includes(normalizeTitle(title))
    );
    return hit
      ? {
          url: String(hit.artworkUrl100).replace('100x100bb', '600x600bb'),
          artist: hit.artistName as string,
          album: hit.collectionName as string,
          source: 'itunes' as const,
          confidence: 'fuzzy' as const,
        }
      : undefined;
  } catch {
    return undefined;
  }
}

const slug = (s: string) =>
  normalizeTitle(s)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const POST = withPlayer(async (req: NextRequest) => {
  // Tunes are shared by everyone, so only the app's owner adds to them
  if (!player().isOwner) return NextResponse.json({ error: 'Only the owner can change the tunes.' }, { status: 403 });
  try {
    const body = await req.json();

    if (body.action === 'lookup') {
      const id = videoIdOf(String(body.url ?? ''));
      if (!id) return NextResponse.json({ error: "That doesn't look like a YouTube link." }, { status: 400 });
      const video = await fetchVideo(id);
      if (!video) return NextResponse.json({ error: "Couldn't find that video on YouTube." }, { status: 404 });
      const tunes = await allTunes();
      const match = body.asNew ? undefined : matchTune(video, tunes);
      // A label's studio upload is the recording to learn from; for anything else, look for it
      const studioFor = async (tune: string, artist: string) => (isTopicChannel(video.channel) ? null : await findStudioVersion(tune, artist, id));
      if (match) {
        const already = match.recordings.some(r => r.youtubeId === id);
        // A live take of a known tune: who's playing, then their studio recording
        const studio = already || !looksLive(video) ? null : await studioFor(match.title, (await guessTune(video).catch(() => null))?.artist ?? '');
        return NextResponse.json({ video, match: { id: match.id, title: match.title, already }, live: looksLive(video), studio });
      }
      const guess = await guessTune(video);
      return NextResponse.json({ video, guess, live: guess.live, studio: await studioFor(guess.title, guess.artist) });
    }

    if (body.action === 'save') {
      const video: Video = { id: String(body.videoId ?? ''), title: String(body.videoTitle ?? ''), channel: String(body.channel ?? '') };
      if (!/^[\w-]{11}$/.test(video.id)) return NextResponse.json({ error: 'Missing video' }, { status: 400 });
      const tunes = await allTunes();
      const added = await readAdded();
      const artistOf = (s: unknown) => (typeof s === 'string' && s.trim()) || video.channel.replace(/ - Topic$/, '');
      const recording = (artist: string): Recording => ({
        youtubeId: video.id,
        artist,
        album: null,
        instrumentation: null,
        bars: null,
        annotated: false, // no timings for your own videos
        source: 'user',
      });

      // Attach to an existing tune (the match, or a new title that turns out to exist)
      const g: Partial<TuneGuess> = body.tune ?? {};
      const target = body.tuneId
        ? tunes.find(t => t.id === body.tuneId)
        : tunes.find(t => normalizeTitle(t.title) === normalizeTitle(String(g.title ?? '')));
      if (body.tuneId && !target) return NextResponse.json({ error: 'Unknown tune' }, { status: 400 });
      if (target) {
        if (!target.recordings.some(r => r.youtubeId === video.id)) {
          const own = added.tunes.find(t => t.id === target.id);
          if (own) own.recordings.push(recording(artistOf(g.artist)));
          else added.recordings[target.id] = [...(added.recordings[target.id] ?? []), recording(artistOf(g.artist))];
          await writeAdded(added);
        }
        return NextResponse.json({ tuneId: target.id });
      }

      const title = String(g.title ?? '').trim();
      if (!title) return NextResponse.json({ error: 'The tune needs a title' }, { status: 400 });
      let id = slug(title) || `tune-${video.id}`;
      while (tunes.some(t => t.id === id)) id = `${id}-2`;
      const artist = artistOf(g.artist);
      const guessed = Array.isArray(body.guessed) ? body.guessed.filter((f: unknown) => typeof f === 'string') : [];
      const cover = await itunesCover(artist, title);
      const tune: Tune = {
        id,
        title,
        composer: g.composer?.trim() || null,
        concertKey: g.concertKey && KEY_RE.test(g.concertKey) ? g.concertKey : null,
        timeSignature: g.timeSignature?.trim() || null,
        tempo: null,
        feel: g.feel?.trim().toUpperCase() || null,
        bars: null,
        chordChanges: [], // none yet
        concepts: [],
        recordings: [recording(artist)],
        ...(cover ? { albumArt: { ...cover, recordingYoutubeId: video.id } } : {}),
        era: null,
        source: 'user',
        guessed,
      };
      added.tunes.push(tune);
      await writeAdded(added);
      return NextResponse.json({ tuneId: id });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    console.error('tunes/youtube', err);
    const readOnly = (err as NodeJS.ErrnoException)?.code === 'EROFS';
    return NextResponse.json(
      { error: readOnly ? "This deployment can't save new tunes (read-only disk)." : err instanceof Error ? err.message : 'Something went wrong' },
      { status: 500 }
    );
  }
});
