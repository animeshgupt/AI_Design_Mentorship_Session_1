'use client';

import { textLink } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import type { Tune } from '@/lib/tunes';
import { loadYouTubeApi, markUnplayable, playableOrder, UNPLAYABLE_CODES, type YTPlayer } from '@/lib/youtubePlayer';

// A tune's "first look": just a recording to listen to, nothing to learn yet.
// A recording that won't play inside the app is skipped for the next one, and tried last next time.

const selectClass =
  'rounded-md border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30';

export default function TuneListen({ tuneId }: { tuneId: string }) {
  const [tune, setTune] = useState<Tune | null>(null);
  const [error, setError] = useState('');
  const [order, setOrder] = useState<number[]>([]); // recording indexes, in the order to try them
  const [pick, setPick] = useState(0); // position in order
  const [note, setNote] = useState('');
  const [allFailed, setAllFailed] = useState(false);
  const failedHere = useRef(new Set<string>());
  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);

  useEffect(() => {
    fetch('/api/tunes')
      .then(r => r.json())
      .then(j => {
        const t: Tune | undefined = j.tunes?.find((x: Tune) => x.id === tuneId);
        if (!t) throw new Error('Tune not found');
        setTune(t);
        setOrder(playableOrder(t.recordings.map(r => r.youtubeId)));
      })
      .catch(e => setError(e.message || 'Could not load the tune'));
  }, [tuneId]);

  const rec = tune && order.length ? tune.recordings[order[pick]] : undefined;
  const videoId = rec?.youtubeId;

  const onFail = useRef<(id: string) => void>(() => {});
  // Kept current in an effect, so the player's error handler sees the latest state
  useEffect(() => {
    onFail.current = (id: string) => {
      if (!tune) return;
      markUnplayable(id);
      failedHere.current.add(id);
      const next = order.findIndex(i => !failedHere.current.has(tune.recordings[i].youtubeId));
      if (next < 0) {
        setAllFailed(true);
        setNote('');
        return;
      }
      setNote(`${rec?.artist ?? 'That recording'} won't play here, switched to ${tune.recordings[order[next]].artist}.`);
      setPick(next);
    };
  });

  useEffect(() => {
    if (!videoId || !hostRef.current) return;
    let cancelled = false;
    const mount = document.createElement('div');
    hostRef.current.replaceChildren(mount);
    loadYouTubeApi().then(YT => {
      if (cancelled) return;
      playerRef.current = new YT.Player(mount, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onError: e => {
            if (!cancelled && UNPLAYABLE_CODES.has(e.data)) onFail.current(videoId);
          },
        },
      });
    });
    return () => {
      cancelled = true;
      playerRef.current?.destroy();
      playerRef.current = null;
    };
  }, [videoId]);

  if (error) return <p className="text-center text-sm text-destructive">{error}</p>;
  if (!tune) return <p className="text-center text-sm text-muted-foreground">Loading recordings…</p>;
  if (!order.length || !rec) return <p className="text-center text-sm text-muted-foreground">No recordings for {tune.title} yet.</p>;
  const youtubeUrl = `https://www.youtube.com/watch?v=${rec.youtubeId}`;

  if (allFailed)
    return (
      <div className="flex flex-col items-center gap-2 rounded-inset border border-border p-6 text-center">
        <p className="text-sm">None of the {tune.title} recordings will play inside the app.</p>
        <a href={youtubeUrl} target="_blank" rel="noreferrer" className={cn('inline-flex items-center gap-1', textLink)}>
          Listen on YouTube ({rec.artist})
          <ExternalLink className="size-4" aria-hidden />
        </a>
      </div>
    );

  return (
    <div className="flex flex-col gap-3">
      {note && <small className="text-center text-muted-foreground">{note}</small>}
      <div ref={hostRef} className="aspect-video w-full overflow-hidden rounded-inset border border-border bg-muted" />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label="Recording"
          value={pick}
          onChange={e => {
            setNote('');
            setPick(Number(e.target.value));
          }}
          className={selectClass}>
          {order.map((i, pos) => (
            <option key={`${tune.recordings[i].youtubeId}-${i}`} value={pos}>
              {tune.recordings[i].artist}
              {tune.recordings[i].year ? ` (${tune.recordings[i].year})` : ''}
            </option>
          ))}
        </select>
        <a
          href={youtubeUrl}
          target="_blank"
          rel="noreferrer"
          className={cn('inline-flex items-center gap-1 text-sm', textLink)}>
          Open on YouTube
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
    </div>
  );
}
