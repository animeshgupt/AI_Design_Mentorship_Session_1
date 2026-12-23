// The tunes catalog (data/tunes/tunes.json): jazz standards with their changes, the
// Foundations concepts they use, and reference recordings. Built from the JSIR dataset
// (CC BY-SA 4.0) and JAAH (CC BY-NC-SA 4.0) — see the file's "attribution"; Recordame added
// by hand. Client-safe. Tunes you add yourself live in data/tunes/added.json (tunesStore.ts).

export type Era = 'early' | 'swing' | 'bebop+';

import raw from '../../data/tunes/tunes.json';
import { writtenKeyName } from './notation';

export type Recording = {
  youtubeId: string;
  artist: string;
  album?: string | null;
  instrumentation?: string | null;
  bars?: number | string | null;
  // Has beat/section timings that line up with this video (JSIR; JAAH when the video's
  // length matches the annotated audio). False for a video whose timing may be off.
  annotated: boolean;
  melodyAt?: number; // roughly where the melody starts, in seconds, for a recording without timings
  source?: 'jsir' | 'jaah' | 'user';
  year?: number | null;
  sections?: { name: string; start: number; end: number }[]; // seconds, JAAH only
};

// The cover is the first album on which the artist released the tune, so it can be older than the
// recording the app plays. A tune first out on a 78 gets the first album that collected it, or the
// 78's own label where no album cover could be found.
export type AlbumArt = {
  url: string; // remote cover image (not downloaded)
  artist: string;
  album: string;
  source: 'coverartarchive' | 'itunes';
  recordingYoutubeId?: string; // the artist's recording to play first
  confidence: 'exact' | 'fuzzy' | 'override';
};

export type Tune = {
  id: string;
  title: string;
  composer?: string | null;
  // e.g. "Ab major" — concert pitch; show writtenKey() instead. This and chordChanges are in the key of
  // the first timed recording, so drills match what the player opens with (tests/recordingKey.test.ts)
  concertKey: string | null;
  timeSignature?: string | null;
  tempo?: string | null; // e.g. "MEDIUM", "UP", "BALLAD"
  feel?: string | null; // e.g. "SWING", "LATIN"
  bars: number | null;
  chordChanges: string[]; // concert pitch, Harte shorthand
  concepts: string[]; // Foundations concept ids
  recordings: Recording[];
  albumArt?: AlbumArt;
  era?: Era | null;
  source: 'jsir' | 'jaah' | 'user';
  guessed?: string[]; // fields the coach guessed from a video title (tunes you added)
  note?: string; // caveat shown with the tune, e.g. hand-entered changes that need checking
};

export type TuneCatalog = { version: number; attribution: string; tunes: Tune[] };

export const tuneCatalog = raw as TuneCatalog;
export const tunes = tuneCatalog.tunes;

export const ERA_LABEL: Record<Era, string> = { early: 'Early jazz', swing: 'Swing', 'bebop+': 'Bebop & later' };

export function getTune(id: string): Tune | undefined {
  return tunes.find(t => t.id === id);
}

/** The artist a tune is listed under: whose album is on the cover, else who plays its first recording. */
export function tuneArtist(tune: Pick<Tune, 'albumArt' | 'recordings'>): string {
  return tune.albumArt?.artist || tune.recordings.find(r => r.artist)?.artist || 'Unknown artist';
}

/** Concert key ("Ab major") → the player's written key ("F major" on alto). Null when unknown. */
export function writtenKey(concertKey: string | null | undefined): string | null {
  const m = /^([A-G](?:#|b)?) (major|minor)$/.exec(concertKey ?? '');
  if (!m) return null;
  const name = writtenKeyName(m[1], m[2] === 'minor');
  return name ? `${name} ${m[2]}` : null;
}

/** YouTube's standard thumbnail for a video. */
export function thumbnailUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
}

/** "MEDIUM UP" → "Medium up" */
export function readableLabel(value: string | null | undefined): string {
  if (!value) return '';
  const s = value.replace(/_/g, ' ').toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}
