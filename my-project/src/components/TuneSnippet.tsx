'use client';

// A tune's cover that plays a short snippet of it: hover (or, on a touch screen, just tap) and
// press Play. The YouTube video takes the cover's place while it plays (YouTube's terms: the
// player stays visible, with nothing over it), then the cover comes back.

import { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SNIPPET_SECONDS, snippetStart } from '@/lib/tuneSnippet';
import type { Tune } from '@/lib/tunes';
import { loadYouTubeApi, markUnplayable, playableOrder, UNPLAYABLE_CODES, type YTPlayer } from '@/lib/youtubePlayer';

const LOAD_TIMEOUT_MS = 12_000;

export default function TuneSnippet({ tune, children }: { tune: Tune; children: React.ReactNode }) {
  // The recordings to try, best first, and the one playing now; null while the cover shows
  const [run, setRun] = useState<{ order: number[]; pos: number } | null>(null);
  const [error, setError] = useState('');
  const hostRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false); // Stop was pressed: hand the focus back to Play

  const rec = run ? tune.recordings[run.order[run.pos]] : undefined;

  function play() {
    // The recording the cover belongs to first, so you hear the album you see
    const order = playableOrder(
      tune.recordings.map(r => r.youtubeId),
      i => tune.recordings[i].youtubeId === tune.albumArt?.recordingYoutubeId
    );
    setError('');
    setRun({ order, pos: 0 });
  }

  function stop() {
    refocus.current = true;
    setRun(null);
  }

  useEffect(() => {
    if (run || !refocus.current) return;
    refocus.current = false;
    playRef.current?.focus();
  }, [run]);

  useEffect(() => {
    if (!rec || !hostRef.current) return;
    const id = rec.youtubeId;
    let cancelled = false;
    let player: YTPlayer | null = null;
    let poll: ReturnType<typeof setInterval> | undefined;
    const mount = document.createElement('div');
    hostRef.current.replaceChildren(mount);

    const giveUp = (message: string) => {
      setError(message);
      setRun(null);
    };
    const timeout = setTimeout(() => giveUp("YouTube didn't load. Check your connection and try again."), LOAD_TIMEOUT_MS);

    // A recording without timings, or timings that fail to load, plays from its start
    const start = rec.annotated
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
            poll = setInterval(() => {
              const state = player?.getPlayerState();
              if (state === 0 || (state === 1 && player!.getCurrentTime() >= from + SNIPPET_SECONDS)) setRun(null);
            }, 250);
          },
          // Won't play on other sites (or is gone): try the next recording
          onError: e => {
            if (cancelled || !UNPLAYABLE_CODES.has(e.data)) return;
            markUnplayable(id);
            if (run && run.pos + 1 < run.order.length) setRun({ ...run, pos: run.pos + 1 });
            else giveUp("This tune's recordings only play on YouTube. Use the links under Recordings.");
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
  }, [rec, run]);

  return (
    <div className="mx-auto flex w-full max-w-64 flex-col items-center gap-2">
      {rec ? (
        <>
          <div ref={hostRef} className="aspect-square w-full overflow-hidden rounded-inset bg-muted" />
          <Button size="sm" variant="outline" autoFocus onClick={stop} className="pointer-coarse:h-11">
            <Square aria-hidden />
            Stop
          </Button>
        </>
      ) : (
        <div className="group relative w-full">
          {children}
          {tune.recordings.length > 0 && (
            <button
              ref={playRef}
              type="button"
              onClick={play}
              aria-label={`Play a snippet of ${tune.title}`}
              className="absolute inset-0 flex cursor-pointer items-center justify-center rounded-inset outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {/* Appears on hover and keyboard focus; always there on touch screens, which have no hover */}
              <span className="flex size-16 items-center justify-center rounded-full bg-background/90 text-foreground opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-has-focus-visible:opacity-100 pointer-coarse:opacity-100">
                <Play className="ml-1 size-7 fill-current" aria-hidden />
              </span>
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-center text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
