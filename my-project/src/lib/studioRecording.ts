// Finding the studio recording of a tune on YouTube, so the tune player plays the version the
// coach knows the key, form and chords of. Labels upload their studio albums as "<Artist> - Topic"
// channels ("Provided to YouTube by …"), which makes those the safest pick. No I/O except
// findStudioVersion, which needs YOUTUBE_API_KEY (it returns null without one).
import { normalizeTitle } from '@/lib/tunesStore';

export type Video = { id: string; title: string; channel: string };

const LIVE = /\b(live|concert|festival|jazz ?fest|session|cover|lesson|tutorial|play[- ]?along|backing track|transcription|solo transcription)\b/i;

/** A label's official studio upload ("Joe Henderson - Topic"). */
export const isTopicChannel = (channel: string) => / - Topic$/.test(channel.trim());

/** True when the video is probably not the studio recording: a live take, a cover, a lesson. */
export function looksLive(video: Video): boolean {
  return !isTopicChannel(video.channel) && LIVE.test(video.title);
}

type SearchItem = { id?: { videoId?: string }; snippet?: { title?: string; channelTitle?: string } };

/**
 * From YouTube search results, the studio recording of `tune`: a Topic channel upload whose title
 * names the tune (and the artist's name in the channel, when one is given), never `excludeId`.
 */
export function pickStudio(items: SearchItem[], tune: string, artist: string, excludeId: string): Video | null {
  const want = normalizeTitle(tune);
  const who = normalizeTitle(artist).split(' ').filter(w => w.length > 2).at(-1) ?? '';
  for (const it of items) {
    const id = it.id?.videoId ?? '';
    const title = it.snippet?.title ?? '';
    const channel = it.snippet?.channelTitle ?? '';
    if (!id || id === excludeId || !isTopicChannel(channel)) continue;
    if (!` ${normalizeTitle(title)} `.includes(` ${want} `)) continue;
    if (who && !normalizeTitle(channel).includes(who)) continue;
    return { id, title, channel };
  }
  return null;
}

/** Searches YouTube for the studio recording of `tune` by `artist`. */
export async function findStudioVersion(tune: string, artist: string, excludeId: string): Promise<Video | null> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key || !tune) return null;
  const q = [artist.replace(/ - Topic$/, ''), tune].filter(Boolean).join(' ');
  try {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${new URLSearchParams({ part: 'snippet', q, type: 'video', maxResults: '10', key })}`);
    if (!res.ok) return null;
    const data = await res.json();
    return pickStudio(data.items ?? [], tune, artist, excludeId);
  } catch {
    return null;
  }
}
