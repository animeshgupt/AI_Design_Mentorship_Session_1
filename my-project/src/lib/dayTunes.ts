// What stands for each day practiced on Today's streak calendar: the tune whose cover is the day's
// sticker, and the items its card lists.

import type { SessionLogRow } from './sessionLog';
import { thumbnailUrl, type Tune } from './tunes';

export type DayTune = { title: string; covers: string[] }; // images to try, best first
export type DayItem = { topic: string; minutes: number };

/** Tune id behind a session_log id: the tune itself, or an item that prepares it. `itemTunes` maps
 *  practice item id → the item's tune field ("autumn-leaves", "for:autumn-leaves", "for:skill:major"). */
function tuneOf(logId: string, itemTunes: Map<string, string>): string {
  const shown = /^routine:(?:recap-tune|first-look-tune):(.+)$/.exec(logId);
  if (shown) return shown[1];
  // Cards made from an item carry its id: "routine:key:<item id>:<key>"
  const itemId = /^routine:(?:key|assignment|recap|first-look):([^:]+)/.exec(logId)?.[1] ?? logId;
  return (itemTunes.get(itemId) ?? '').trim().replace(/^for:/, '');
}

/** Per practice date, the tune with the most minutes. Days without a tune are left out. */
export function dayTunes(rows: Pick<SessionLogRow, 'notion_id' | 'minutes_practiced' | 'practiced_at'>[], itemTunes: Map<string, string>, tunes: Tune[]): Record<string, DayTune> {
  const byId = new Map(tunes.map(t => [t.id, t]));
  const minutes = new Map<string, Map<Tune, number>>();
  for (const r of rows) {
    const tune = byId.get(tuneOf(r.notion_id, itemTunes));
    if (!tune) continue; // no tune, or a skill ("for:skill:major")
    const day = minutes.get(r.practiced_at) ?? new Map<Tune, number>();
    day.set(tune, (day.get(tune) ?? 0) + r.minutes_practiced);
    minutes.set(r.practiced_at, day);
  }
  return Object.fromEntries(
    [...minutes].map(([date, day]) => {
      const [tune] = [...day].reduce((most, next) => (next[1] > most[1] ? next : most));
      const video = tune.recordings[0]?.youtubeId;
      return [date, { title: tune.title, covers: [tune.albumArt?.url, video && thumbnailUrl(video)].filter((u): u is string => !!u) }];
    })
  );
}

/** Per practice date from `since` on, what was played, most minutes first. An item played in several
 *  keys is logged once per key: it becomes one line. */
export function dayItems(rows: Pick<SessionLogRow, 'topic' | 'minutes_practiced' | 'practiced_at'>[], since: string): Record<string, DayItem[]> {
  const days: Record<string, DayItem[]> = {};
  for (const r of rows) {
    if (r.practiced_at < since) continue;
    const day = (days[r.practiced_at] ??= []);
    const seen = day.find(i => i.topic === r.topic);
    if (seen) seen.minutes += r.minutes_practiced;
    else day.push({ topic: r.topic, minutes: r.minutes_practiced });
  }
  for (const day of Object.values(days)) day.sort((a, b) => b.minutes - a.minutes);
  return days;
}
