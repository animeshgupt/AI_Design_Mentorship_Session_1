'use client';

// A tune's cover with a Play / Stop button below it, for a short snippet of the tune. The YouTube video takes the cover's place while it plays (YouTube's terms: the
// player stays visible, with nothing over it), then the cover comes back.

import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SNIPPET_SECONDS, snippetStart } from '@/lib/tuneSnippet';
import type { Tune } from '@/lib/tunes';
import { loadYouTubeApi, markUnplayable, playableOrder, UNPLAYABLE_CODES, type YTPlayer } from '@/lib/youtubePlayer';

const LOAD_TIMEOUT_MS = 12_000;
// Ready but still silent after this long: the browser wants a press on the video itself
const START_TIMEOUT_MS = 5_000;

export default function TuneSnippet({ tune, children }: { tune: Tune; children: React.ReactNode }) {
  // The recordings to try, best first, and the one playing now; null while the cover shows
  const [run, setRun] = useState<{ order: number[]; pos: number } | null>(null);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false); // the video shows, but the browser didn't let it start
  const hostRef = useRef<HTMLDivElement>(null);

  const rec = run ? tune.recordings[run.order[run.pos]] : undefined;
  // Not `rec` itself: the tunes can reload, and a new copy of the same recording would restart the video
  const id = rec?.youtubeId;
  const annotated = !!rec?.annotated;

  function play() {
    // The recording the cover belongs to first, so you hear the album you see
    const order = playableOrder(
      tune.recordings.map(r => r.youtubeId),
      i => tune.recordings[i].youtubeId === tune.albumArt?.recordingYoutubeId
    );
    setError('');
    setRun({ order, pos: 0 });
  }

  useEffect(() => {
    if (!id || !hostRef.current) return;
    let cancelled = false;
    let player: YTPlayer | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    const mount = document.createElement('div');
    hostRef.current.replaceChildren(mount);
    setBlocked(false);

    const giveUp = (message: string) => {
      setError(message);
      setRun(null);
    };
    const timeout = setTimeout(() => giveUp("YouTube didn't load. Check your connection and try again."), LOAD_TIMEOUT_MS);

    // A recording without timings, or timings that fail to load, plays from its start
    const start = annotated
      ? fetch(`/api/tunes/timings/${id}`)
          .then(r => (r.ok ? r.json() : null))
          .then(snippetStart)
          .catch(() => 0)
      : Promise.resolve(0);

    Promise.all([loadYouTubeApi(), start]).then(([YT, from]) => {
      if (cancelled) return;
      player = new YT.Player(mount, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 1, start: from, rel: 0, playsinline: 1 },
        events: {
          onReady: () => {
            if (cancelled) return;
            clearTimeout(timeout);
            player?.playVideo();
            const readyAt = Date.now();
            let started = false;
            poll = setInterval(() => {
              const state = player?.getPlayerState();
              if (state === 1 && !started) {
                started = true;
                setBlocked(false);
              }
              // Still silent, and not loading (3): the block wasn't reported
              if (!started && state !== 3 && Date.now() - readyAt >= START_TIMEOUT_MS) setBlocked(true);
              if (state === 0 || (state === 1 && player!.getCurrentTime() >= from + SNIPPET_SECONDS)) setRun(null);
            }, 250);
          },
          onAutoplayBlocked: () => {
            if (!cancelled) setBlocked(true);
          },
          // Try the next recording. Only a video that's gone or YouTube-only is remembered as failed
          onError: e => {
            if (cancelled) return;
            const unplayable = UNPLAYABLE_CODES.has(e.data);
            if (unplayable) markUnplayable(id);
            if (run && run.pos + 1 < run.order.length) setRun({ ...run, pos: run.pos + 1 });
            else if (unplayable) giveUp("This tune's recordings only play on YouTube. Use the links under Recordings.");
            else giveUp(`YouTube couldn't play this tune (error ${e.data}).`);
          },
        },
      });
    });
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      clearInterval(poll);
      player?.destroy();
    };
  }, [id, annotated, run]);

  return (
    // Phones: the cover fills the sheet, but never so tall that Play is off the screen
    <div className="mx-auto flex w-full max-w-[52dvh] flex-col items-center gap-2 sm:max-w-64">
      {rec ? <div ref={hostRef} className="aspect-square w-full overflow-hidden rounded-inset bg-muted" /> : children}
      {tune.recordings.length > 0 && (
        // One button that changes in place, so it keeps the focus and nothing below it moves
        <Button
          size="sm"
          variant="outline"
          onClick={rec ? () => setRun(null) : play}
          aria-label={rec ? 'Stop' : `Play a snippet of ${tune.title}`}
          className="pointer-coarse:h-11"
        >
          {rec ? <Square aria-hidden /> : <Play aria-hidden />}
          {rec ? 'Stop' : 'Play'}
        </Button>
      )}
      {rec && blocked && (
        <p role="status" className="text-center text-sm text-muted-foreground">
          Press play on the video to hear it.
        </p>
      )}
      {error && (
        <p role="alert" className="text-center text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
