'use client';

// A tune's cover with a Play / Stop button below it, for a short snippet of the tune. The YouTube video takes the cover's place while it plays (YouTube's terms: the
// player stays visible, with nothing over it), then the cover comes back.
//
// The video is made ready under the cover as soon as the tune opens. Safari only lets a page start
// sound from inside the click itself, so loading the video after the click left it silent. It also
// means recordings that only play on YouTube are skipped before you press Play.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SNIPPET_SECONDS, snippetStart } from '@/lib/tuneSnippet';
import type { Tune } from '@/lib/tunes';
import { loadYouTubeApi, markUnplayable, playableOrder, UNPLAYABLE_CODES, type YTPlayer } from '@/lib/youtubePlayer';

const LOAD_TIMEOUT_MS = 12_000;
// Playing was asked for but it's still silent after this long: the browser wants a press on the video itself
const START_TIMEOUT_MS = 3_000;

/** The recordings to try, best first: the cover's artist, so you hear who you see. */
const orderFor = (tune: Tune) =>
  playableOrder(
    tune.recordings.map(r => r.youtubeId),
    i => tune.recordings[i].youtubeId === tune.albumArt?.recordingYoutubeId
  ).map(i => tune.recordings[i].youtubeId);

export default function TuneSnippet({ tune, children }: { tune: Tune; children: React.ReactNode }) {
  // The recordings to try and the one that's up; a new object starts over
  const [queue, setQueue] = useState(() => ({ ids: orderFor(tune), pos: 0 }));
  const [ready, setReady] = useState<{ player: YTPlayer; id: string; from: number } | null>(null);
  const [playing, setPlaying] = useState(false); // the video shows in place of the cover
  const [failure, setFailure] = useState(''); // why nothing can play; shown once you've pressed Play
  const [pressed, setPressed] = useState(false);
  const [blocked, setBlocked] = useState(false); // the video shows, but the browser didn't let it start
  const hostRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<YTPlayer | null>(null); // the player on the page: YouTube's throws if used once it's destroyed

  const id = queue.ids[queue.pos];
  const recording = tune.recordings.find(r => r.youtubeId === id);
  const annotated = !!recording?.annotated;
  const melodyAt = recording?.melodyAt ?? 0;

  const fail = useCallback((message: string) => {
    setFailure(message);
    setPlaying(false);
  }, []);

  // Get the video ready, silent, under the cover
  useEffect(() => {
    if (!id || !hostRef.current) return;
    let cancelled = false;
    let player: YTPlayer | null = null;
    const mount = document.createElement('div');
    hostRef.current.replaceChildren(mount);

    // Without timings, or when they fail to load: from roughly the melody if that's known, else the start
    const start = annotated
      ? fetch(`/api/tunes/timings/${id}`)
          .then(r => (r.ok ? r.json() : null))
          .then(snippetStart)
          .catch(() => melodyAt)
      : Promise.resolve(melodyAt);

    Promise.all([loadYouTubeApi(), start]).then(([YT, from]) => {
      if (cancelled) return;
      player = new YT.Player(mount, {
        videoId: id,
        width: '100%',
        height: '100%',
        playerVars: { autoplay: 0, start: from, rel: 0, playsinline: 1 },
        events: {
          onReady: () => {
            if (cancelled || !player) return;
            liveRef.current = player;
            setReady({ player, id, from });
          },
          onAutoplayBlocked: () => {
            if (!cancelled) setBlocked(true);
          },
          // Try the next recording. Only a video that's gone or YouTube-only is remembered as failed
          onError: e => {
            if (cancelled) return;
            const unplayable = UNPLAYABLE_CODES.has(e.data);
            if (unplayable) markUnplayable(id);
            if (queue.pos + 1 < queue.ids.length) setQueue({ ...queue, pos: queue.pos + 1 });
            else if (unplayable) fail("This tune's recordings only play on YouTube. Use the links under Recordings.");
            else fail(`YouTube couldn't play this tune (error ${e.data}).`);
          },
        },
      });
    });
    return () => {
      cancelled = true;
      liveRef.current = null;
      setReady(null);
      player?.destroy();
    };
  }, [id, annotated, melodyAt, queue, fail]);

  // While it plays: end it on time, and notice when it can't load or start
  useEffect(() => {
    if (!playing) return;
    if (!ready) {
      const timeout = setTimeout(() => fail("YouTube didn't load. Check your connection and try again."), LOAD_TIMEOUT_MS);
      return () => clearTimeout(timeout);
    }
    const { player, id, from } = ready;
    // Pressed before the video was ready. Otherwise the click already started it
    if (liveRef.current === player && ![1, 3].includes(player.getPlayerState())) player.playVideo();
    const since = Date.now();
    let started = false;
    const poll = setInterval(() => {
      const state = player.getPlayerState();
      if (state === 1 && !started) {
        started = true;
        setBlocked(false);
      }
      // Still silent, and not loading (3): the block wasn't reported
      if (!started && state !== 3 && Date.now() - since >= START_TIMEOUT_MS) setBlocked(true);
      if (state === 0 || (state === 1 && player.getCurrentTime() >= from + SNIPPET_SECONDS)) setPlaying(false);
    }, 250);
    return () => {
      clearInterval(poll);
      setBlocked(false);
      // Silent again, and ready for the next Play
      if (liveRef.current === player) player.cueVideoById({ videoId: id, startSeconds: from });
    };
  }, [playing, ready, fail]);

  function play() {
    liveRef.current?.playVideo(); // here, inside the click: Safari refuses it any later
    setPressed(true);
    setPlaying(true);
    if (failure) {
      setFailure('');
      setQueue({ ids: orderFor(tune), pos: 0 });
    }
  }

  return (
    // Phones: the cover fills the sheet, but never so tall that Play is off the screen
    <div className="mx-auto flex w-full max-w-[52dvh] flex-col items-center gap-2 sm:max-w-64">
      <div className="grid w-full *:[grid-area:1/1]">
        <div ref={hostRef} inert={!playing} className={cn('aspect-square w-full overflow-hidden rounded-inset', playing && 'bg-muted')} />
        <div className={cn('z-10', playing && 'invisible')}>{children}</div>
      </div>
      {tune.recordings.length > 0 && (
        // One button that changes in place, so it keeps the focus and nothing below it moves
        <Button
          size="sm"
          variant="outline"
          onClick={playing ? () => setPlaying(false) : play}
          aria-label={playing ? 'Stop' : `Play a snippet of ${tune.title}`}
          className="pointer-coarse:h-11"
        >
          {playing ? <Square aria-hidden /> : <Play aria-hidden />}
          {playing ? 'Stop' : 'Play'}
        </Button>
      )}
      {playing && blocked && (
        <p role="status" className="text-center text-sm text-muted-foreground">
          Press play on the video to hear it.
        </p>
      )}
      {pressed && !playing && failure && (
        <p role="alert" className="text-center text-sm text-destructive">
          {failure}
        </p>
      )}
    </div>
  );
}
