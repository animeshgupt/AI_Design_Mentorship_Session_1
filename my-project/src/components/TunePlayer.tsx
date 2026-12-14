'use client';

// The tune tools in the session player: work on one part of a tune at a time.
//
// A form strip shows the tune's parts (A A B A…) and bars; tap a part or drag across bars to
// choose what to work on. Everything below follows that part: the recording loops just those
// bars, at a chosen speed (with a 0.5× → 0.75× → 1× tempo ladder), the chord chart shows those
// bars in written Eb with the current bar lit, call and response plays two bars then leaves
// two bars of space for you, and the guidance fits the tune's stage (melody → backing →
// improv). "Part learned" saves progress per part.
//
// Timings come from annotated recordings (JSIR / JAAH). A recording without them still plays,
// with a manual A–B loop.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ExternalLink, Pause, Play, Repeat, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { writtenChord } from '@/lib/chords';
import { readableLabel, writtenKey, type Tune } from '@/lib/tunes';
import { formParts, TUNE_STAGES, type FormPart, type TuneStage } from '@/lib/tuneStage';
import { usePracticeData } from '@/components/PracticeData';

// ---------- YouTube IFrame API (loaded once, no dependency) ----------
type YTPlayer = {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number; // 1 playing, 2 paused
  getDuration(): number;
  setPlaybackRate(rate: number): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string;
      width?: string;
      height?: string;
      playerVars?: Record<string, number | string>;
      events?: { onReady?: () => void };
    }
  ) => YTPlayer;
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}
let ytApi: Promise<YTNamespace> | null = null;
function loadYouTubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytApi ??= new Promise(resolve => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT!);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(script);
  });
  return ytApi;
}

// ---------- data ----------
type Timing = {
  beatsPerBar: number;
  bars: number[]; // downbeat seconds
  end: number;
  chords: string[]; // concert, per bar; "" = chord continues
  sections: { name: string; bar: number }[];
};

const LADDER = [0.5, 0.75, 1];
const CLEAN_TO_STEP = 2;
const partKey = (p: { startBar: number; endBar: number }) => `${p.startBar}-${p.endBar}`;
const partName = (p: FormPart | { startBar: number; endBar: number; label?: string }, parts: FormPart[]) => {
  const named = parts.find(x => x.startBar === p.startBar && x.endBar === p.endBar);
  const bars = p.startBar === p.endBar ? `bar ${p.startBar}` : `bars ${p.startBar}–${p.endBar}`;
  return named && /^[A-Z]$/.test(named.label) ? `${named.label} section (${bars})` : bars;
};

const selectClass =
  'rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

export default function TunePlayer({
  tuneId,
  itemId,
  initialStage,
}: {
  tuneId: string;
  itemId: string;
  initialStage: TuneStage;
}) {
  const [tune, setTune] = useState<Tune | null>(null);
  const [loadError, setLoadError] = useState('');
  const [recIndex, setRecIndex] = useState(0);
  const [syncedTiming, setTiming] = useState<Timing | null>(null); // from the dataset
  const [duration, setDuration] = useState(0);
  // Recordings without timings: bar 1 of the head + tempo, set by you, per video
  const [approxSettings, setApproxSettings] = useState<Record<string, { start: number | null; bpm: number }>>({});
  const taps = useRef<number[]>([]);
  const [chorus, setChorus] = useState(0); // index into timing.sections
  const [partChoice, setPartChoice] = useState<{ startBar: number; endBar: number } | null>(null);
  const [focus, setFocus] = useState<{ startBar: number; endBar: number } | null>(null); // narrower loop from the chart
  const [stage, setStage] = useState<TuneStage>(initialStage);
  const [learned, setLearned] = useState<Set<string>>(new Set());
  const { refresh: refreshPractice } = usePracticeData(); // parts learned and stage feed goal progress
  const [segmentsInDb, setSegmentsInDb] = useState(false);
  const [rate, setRate] = useState(1);
  const [ladders, setLadders] = useState<Record<string, { rung: number; clean: number } | null>>({});
  const [callResponse, setCallResponse] = useState(false);
  const [waiting, setWaiting] = useState(false); // call and response: your turn
  const [manualLoop, setManualLoop] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [playing, setPlaying] = useState(false);
  const [now, setNow] = useState(0);
  const [ready, setReady] = useState(false);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const playerRef = useRef<YTPlayer | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const crNext = useRef<number | null>(null); // form bar where call and response next pauses
  const crTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ----- load the tune, its learned parts, and the chosen recording's timings -----
  useEffect(() => {
    fetch('/api/tunes')
      .then(r => r.json())
      .then(j => {
        const t: Tune | undefined = j.tunes?.find((x: Tune) => x.id === tuneId);
        if (!t) throw new Error('Tune not found');
        setTune(t);
        const firstSynced = t.recordings.findIndex(r => r.annotated && r.youtubeId);
        setRecIndex(firstSynced >= 0 ? firstSynced : 0);
      })
      .catch(e => setLoadError(e.message || 'Could not load the tune'));
  }, [tuneId]);

  const localKey = `tune-segments:${tuneId}`;
  useEffect(() => {
    fetch(`/api/tunes/segments?tuneId=${encodeURIComponent(tuneId)}`)
      .then(r => r.json())
      .then(j => {
        if (j.configured) {
          setSegmentsInDb(true);
          setLearned(new Set((j.segments ?? []).map(partKey)));
        } else throw new Error('not configured');
      })
      .catch(() => {
        // Table not created yet (or offline): keep progress on this device
        try {
          setLearned(new Set(JSON.parse(localStorage.getItem(localKey) ?? '[]')));
        } catch {
          /* ignore */
        }
      });
  }, [tuneId, localKey]);

  const recording = tune?.recordings[recIndex];
  function chooseRecording(i: number) {
    setRecIndex(i);
    setTiming(null);
    setChorus(0);
    setManualLoop({ a: null, b: null });
    resetCallResponse();
  }
  useEffect(() => {
    if (!recording?.annotated || !recording.youtubeId) return;
    fetch(`/api/tunes/timings/${recording.youtubeId}`)
      .then(r => (r.ok ? r.json() : null))
      .then((t: Timing | null) => {
        if (!t) return;
        setTiming(t);
        // Start on the first head chorus that's at least the length of the form
        const formBars = tune?.chordChanges.length ?? 0;
        const length = (i: number) => (t.sections[i + 1]?.bar ?? t.bars.length) - t.sections[i].bar;
        const head = t.sections.findIndex((s, i) => /head|theme|ensemble/i.test(s.name) && length(i) >= Math.max(1, formBars - 1));
        const any = t.sections.findIndex((_, i) => length(i) >= Math.max(1, formBars - 1));
        setChorus(head >= 0 ? head : Math.max(0, any));
      })
      .catch(() => setTiming(null));
  }, [recording?.youtubeId, recording?.annotated, tune?.chordChanges.length]);

  // ----- the form and the chosen part -----
  const formBars = tune?.chordChanges.length ?? 0;

  // Approximate timing for a recording without bar timings: evenly spaced bars from where you
  // say bar 1 of the head starts, at your tempo, the form repeating to the end of the video.
  const approxKey = recording?.youtubeId ? `tune-approx:${recording.youtubeId}` : null;
  const defaultBpm = { SLOW: 80, BALLAD: 70, MEDIUM: 140, 'MEDIUM UP': 180, UP: 240 }[tune?.tempo ?? ''] ?? 160;
  const approx = useMemo(() => {
    if (!approxKey) return { start: null, bpm: defaultBpm };
    if (approxKey in approxSettings) return approxSettings[approxKey];
    try {
      return JSON.parse(localStorage.getItem(approxKey) ?? 'null') ?? { start: null, bpm: defaultBpm };
    } catch {
      return { start: null, bpm: defaultBpm };
    }
  }, [approxKey, approxSettings, defaultBpm]);
  function saveApprox(next: { start: number | null; bpm: number }) {
    if (!approxKey) return;
    const clean = { start: next.start === null ? null : Math.max(0, Math.round(next.start * 100) / 100), bpm: Math.min(400, Math.max(30, Math.round(next.bpm))) };
    setApproxSettings(s => ({ ...s, [approxKey]: clean }));
    localStorage.setItem(approxKey, JSON.stringify(clean));
    resetCallResponse();
  }
  // t: the click's timestamp (ms)
  function tapTempo(t: number) {
    taps.current = [...taps.current.filter(x => t - x < 3000), t].slice(-6);
    if (taps.current.length >= 3) {
      const gaps = taps.current.slice(1).map((x, i) => x - taps.current[i]);
      saveApprox({ ...approx, bpm: 60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length) });
    }
  }
  const approxTiming = useMemo<Timing | null>(() => {
    if (syncedTiming || !tune || !formBars || approx.start === null || !duration) return null;
    const beatsPerBar = Number((tune.timeSignature ?? '4/4').split('/')[0]) || 4;
    const barSeconds = (beatsPerBar * 60) / approx.bpm;
    const bars: number[] = [];
    for (let t = approx.start; t < duration && bars.length < 2000; t += barSeconds) bars.push(Math.round(t * 100) / 100);
    if (!bars.length) return null;
    return {
      beatsPerBar,
      bars,
      end: Math.min(duration, approx.start + bars.length * barSeconds),
      chords: bars.map((_, i) => tune.chordChanges[i % formBars]),
      sections: Array.from({ length: Math.ceil(bars.length / formBars) }, (_, k) => ({ name: `Chorus ${k + 1}`, bar: k * formBars })),
    };
  }, [syncedTiming, tune, formBars, approx, duration]);
  const timing = syncedTiming ?? approxTiming;
  const approximate = !syncedTiming && !!approxTiming;
  const parts = useMemo(() => (tune ? formParts(tune.chordChanges) : []), [tune]);
  // Until you choose one, the part is the first not learned yet
  const defaultPart = useMemo(() => parts.find(p => !learned.has(partKey(p))) ?? parts[0] ?? null, [parts, learned]);
  const part = partChoice ?? defaultPart;
  const loop = focus ?? part;

  // Form bar (1-based) ↔ recording bar index, inside the chosen chorus
  const chorusStart = timing?.sections[chorus]?.bar ?? 0;
  const recBarOf = useCallback((formBar: number) => chorusStart + formBar - 1, [chorusStart]);
  const timeOfFormBar = useCallback(
    (formBar: number) => {
      if (!timing) return null;
      const i = recBarOf(formBar);
      return i < timing.bars.length ? timing.bars[i] : timing.end;
    },
    [timing, recBarOf]
  );
  const currentRecBar = useMemo(() => {
    if (!timing) return -1;
    let lo = 0;
    let hi = timing.bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (timing.bars[mid] <= now + 0.05) lo = mid;
      else hi = mid - 1;
    }
    return now + 0.05 < timing.bars[0] ? -1 : lo;
  }, [timing, now]);
  const currentFormBar =
    currentRecBar >= chorusStart && currentRecBar < chorusStart + formBars ? currentRecBar - chorusStart + 1 : null;

  const loopTimes = useMemo(() => {
    if (timing && loop) {
      const a = timeOfFormBar(loop.startBar);
      const b = timeOfFormBar(loop.endBar + 1);
      return a !== null && b !== null ? { a, b } : null;
    }
    if (!timing && manualLoop.a !== null && manualLoop.b !== null && manualLoop.b > manualLoop.a)
      return { a: manualLoop.a, b: manualLoop.b };
    return null;
  }, [timing, loop, timeOfFormBar, manualLoop]);

  // ----- player -----
  const videoId = recording?.youtubeId;
  useEffect(() => {
    if (!videoId || !hostRef.current) return;
    let cancelled = false;
    setReady(false);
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
          onReady: () => {
            if (cancelled) return;
            setReady(true);
            setDuration(playerRef.current?.getDuration() ?? 0);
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

  useEffect(() => {
    if (ready) playerRef.current?.setPlaybackRate(rate);
  }, [rate, ready]);

  // Poll the playhead: keep the loop, run call and response, light the current bar.
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      const t = p.getCurrentTime();
      setNow(t);
      setPlaying(p.getPlayerState() === 1);
      if (p.getPlayerState() !== 1) return;
      if (loopTimes && (t >= loopTimes.b - 0.03 || t < loopTimes.a - 1)) {
        p.seekTo(loopTimes.a, true);
        crNext.current = loop ? loop.startBar + 2 : null;
        return;
      }
      if (callResponse && timing && loop) {
        crNext.current ??= loop.startBar + 2;
        const pauseAt = timeOfFormBar(crNext.current);
        const phraseStart = timeOfFormBar(crNext.current - 2);
        if (pauseAt !== null && phraseStart !== null && crNext.current <= loop.endBar && t >= pauseAt - 0.03) {
          p.pauseVideo();
          setWaiting(true);
          const gapMs = ((pauseAt - phraseStart) / rate) * 1000;
          crTimer.current = setTimeout(() => {
            crNext.current = (crNext.current ?? loop.startBar) + 2;
            setWaiting(false);
            playerRef.current?.playVideo();
          }, gapMs);
        }
      }
    }, 80);
    return () => clearInterval(id);
  }, [ready, loopTimes, callResponse, timing, loop, timeOfFormBar, rate]);

  // Changing the loop or turning call and response off resets the phrase counter
  function resetCallResponse() {
    crNext.current = null;
    if (crTimer.current) clearTimeout(crTimer.current);
    setWaiting(false);
  }
  useEffect(() => () => {
    if (crTimer.current) clearTimeout(crTimer.current);
  }, []);

  function playFromLoopStart() {
    const p = playerRef.current;
    if (!p) return;
    if (loopTimes) p.seekTo(loopTimes.a, true);
    crNext.current = null;
    p.playVideo();
  }

  function togglePlay() {
    const p = playerRef.current;
    if (!p) return;
    if (playing || waiting) {
      if (crTimer.current) clearTimeout(crTimer.current);
      setWaiting(false);
      p.pauseVideo();
    } else if (loopTimes && (now < loopTimes.a || now >= loopTimes.b)) playFromLoopStart();
    else p.playVideo();
  }

  function choosePart(p: { startBar: number; endBar: number }) {
    setPartChoice(p);
    setFocus(null);
    resetCallResponse();
    const saved = ladderOf(p);
    if (saved) setRate(LADDER[saved.rung]);
    if (timing && ready) {
      const t = timeOfFormBar(p.startBar);
      if (t !== null) playerRef.current?.seekTo(t, true);
    }
  }

  // ----- tempo ladder (per part, on this device) -----
  const ladderKeyOf = (p: { startBar: number; endBar: number }) => `tune-ladder:${tuneId}:${partKey(p)}`;
  function ladderOf(p: { startBar: number; endBar: number } | null): { rung: number; clean: number } | null {
    if (!p) return null;
    const key = ladderKeyOf(p);
    if (key in ladders) return ladders[key];
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  }
  const ladder = ladderOf(part);
  const ladderKey = part ? ladderKeyOf(part) : null;
  function saveLadder(next: { rung: number; clean: number } | null) {
    if (ladderKey) setLadders(l => ({ ...l, [ladderKey]: next }));
    if (ladderKey) {
      if (next) localStorage.setItem(ladderKey, JSON.stringify(next));
      else localStorage.removeItem(ladderKey);
    }
    if (next) setRate(LADDER[next.rung]);
  }
  function markClean() {
    const l = ladder ?? { rung: 0, clean: 0 };
    const clean = l.clean + 1;
    if (clean >= CLEAN_TO_STEP && l.rung < LADDER.length - 1) saveLadder({ rung: l.rung + 1, clean: 0 });
    else saveLadder({ rung: l.rung, clean: Math.min(clean, CLEAN_TO_STEP) });
  }

  // ----- part learned -----
  async function toggleLearned() {
    if (!part) return;
    const key = partKey(part);
    const nowLearned = !learned.has(key);
    const next = new Set(learned);
    if (nowLearned) next.add(key);
    else next.delete(key);
    setLearned(next);
    const label = parts.find(p => partKey(p) === key)?.label;
    try {
      const res = await fetch('/api/tunes/segments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tuneId, ...part, label, learned: nowLearned }),
      });
      const j = await res.json();
      if (!res.ok || !j.configured) throw new Error();
      setSegmentsInDb(true);
      refreshPractice();
    } catch {
      setSegmentsInDb(false);
      localStorage.setItem(localKey, JSON.stringify([...next]));
    }
  }

  // ----- stage -----
  function chooseStage(s: TuneStage) {
    setStage(s);
    fetch('/api/tunes/stage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, stage: s }),
    })
      .then(() => refreshPractice())
      .catch(() => {});
  }

  // ----- chart: the part's bars, written pitch -----
  const chartBars = useMemo(() => {
    if (!tune || !part) return [];
    let carried = '';
    // Chord in effect before the part starts, for a first bar that only says "continues"
    if (timing) {
      for (let i = recBarOf(part.startBar) - 1; i >= 0 && !carried; i--) carried = timing.chords[i]?.split(' ').at(-1) ?? '';
    }
    const out: { formBar: number; chords: string[]; continued: boolean }[] = [];
    for (let f = part.startBar; f <= part.endBar; f++) {
      const raw = timing ? (timing.chords[recBarOf(f)] ?? '') : (tune.chordChanges[f - 1] ?? '');
      const tokens = raw.split(/\s+/).filter(t => t && t !== '%');
      if (tokens.length) {
        carried = tokens.at(-1)!;
        out.push({ formBar: f, chords: tokens, continued: false });
      } else out.push({ formBar: f, chords: carried ? [carried] : [], continued: true });
    }
    return out;
  }, [tune, part, timing, recBarOf]);

  const currentChord = useMemo(() => {
    const bar = chartBars.find(b => b.formBar === (currentFormBar ?? loop?.startBar));
    return bar?.chords.at(-1) ? writtenChord(bar.chords.at(-1)!) : null;
  }, [chartBars, currentFormBar, loop]);

  if (loadError) return <p className="text-sm text-destructive">{loadError}</p>;
  if (!tune) return <p className="text-sm text-muted-foreground">Loading the tune…</p>;
  if (!recording?.youtubeId) return <p className="text-sm text-muted-foreground">No recording for this tune yet.</p>;

  const partLearned = part ? learned.has(partKey(part)) : false;
  const dragRange = drag && { startBar: Math.min(drag.from, drag.to), endBar: Math.max(drag.from, drag.to) };
  const shownPart = dragRange ?? part;

  return (
    <div className="flex flex-col gap-5 text-left">
      {/* Stage — what to do with the part today */}
      <section className="flex flex-col gap-3 rounded-inset border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3>
            {stage === 'Melody' ? 'Learn the melody' : stage === 'Backing' ? 'Play it with a band' : 'Improvise on it'}
            {part && <span className="font-normal text-muted-foreground"> · {partName(part, parts)}</span>}
          </h3>
          <div className="flex gap-1" role="group" aria-label="Stage">
            {TUNE_STAGES.map(s => (
              <Button
                key={s}
                size="xs"
                variant={stage === s ? 'secondary' : 'ghost'}
                aria-pressed={stage === s}
                onClick={() => chooseStage(s)}
              >
                {s}
              </Button>
            ))}
          </div>
        </div>
        {stage === 'Melody' && (
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-foreground/80">
            <li>Listen to the part twice without playing.</li>
            <li>Sing it until you can sing it without the recording.</li>
            <li>Turn on call and response and play each 2-bar phrase back in the gap.</li>
            <li>Climb the tempo ladder, then play the whole part with the record.</li>
          </ol>
        )}
        {stage === 'Backing' && (
          <div className="flex flex-col gap-2 text-sm text-foreground/80">
            <p>
              Play the melody of this part over a play-along, then with the original at 1× and the volume low, so you
              lead and the record follows.
            </p>
            <a
              href={`https://www.youtube.com/results?${new URLSearchParams({ search_query: `${tune.title} backing track play along` })}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 self-start text-foreground underline underline-offset-4 hover:text-foreground/70"
            >
              Find a play-along for {tune.title}
              <ExternalLink className="size-3" aria-hidden />
            </a>
          </div>
        )}
        {stage === 'Improv' && (
          <div className="flex flex-col gap-1 text-sm text-foreground/80">
            <p>Start with guide tones: land on the 3rd or 7th of each chord on beat 1, then fill in with chord tones.</p>
            {currentChord && (
              <p>
                <span className="font-medium text-foreground">{currentChord.symbol}</span> · guide tones{' '}
                <span className="font-medium text-primary">{currentChord.guideTones.join(' ') || '—'}</span> · chord tones{' '}
                {currentChord.tones.join(' ')}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Form strip — the tune's parts and bars. Tap a part, or drag across bars. */}
      {parts.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3>Form</h3>
            <small className="text-muted-foreground">
              {formBars} bars{tune.concertKey ? ` · ${writtenKey(tune.concertKey)}` : ''}
              {tune.feel ? ` · ${readableLabel(tune.feel)}` : ''} · tap a part or drag across bars
            </small>
          </div>
          <div
            className="flex flex-wrap gap-2 select-none"
            onPointerLeave={() => drag && setDrag(null)}
            onPointerUp={() => {
              if (dragRange) choosePart(dragRange);
              setDrag(null);
            }}
          >
            {parts.map(p => {
              const isLearned = learned.has(partKey(p));
              return (
                <div key={partKey(p)} className="flex flex-col gap-1">
                  <button
                    type="button"
                    onClick={() => choosePart(p)}
                    className={cn(
                      'rounded-control border px-2 py-0.5 text-xs font-medium transition-colors',
                      isLearned ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-foreground',
                      part && partKey(part) === partKey(p) && 'ring-2 ring-ring'
                    )}
                    aria-pressed={!!part && partKey(part) === partKey(p)}
                  >
                    {p.label}
                    {isLearned && <Check className="ml-1 inline size-3" aria-label="learned" />}
                  </button>
                  <div className="flex gap-0.5">
                    {Array.from({ length: p.endBar - p.startBar + 1 }, (_, i) => p.startBar + i).map(bar => {
                      const inPart = !!shownPart && bar >= shownPart.startBar && bar <= shownPart.endBar;
                      return (
                        <span
                          key={bar}
                          role="presentation"
                          onPointerDown={e => {
                            e.preventDefault();
                            setDrag({ from: bar, to: bar });
                          }}
                          onPointerEnter={() => drag && setDrag({ ...drag, to: bar })}
                          title={`Bar ${bar}`}
                          className={cn(
                            'h-5 w-3 cursor-pointer rounded-full transition-colors',
                            inPart ? 'bg-primary' : isLearned ? 'bg-primary/40' : 'bg-muted',
                            bar === currentFormBar && 'ring-2 ring-ring'
                          )}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* The recording */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {tune.recordings.length > 1 && (
            <select
              aria-label="Recording"
              value={recIndex}
              onChange={e => chooseRecording(Number(e.target.value))}
              className={selectClass}
            >
              {tune.recordings.map((r, i) => (
                <option key={`${r.youtubeId}-${i}`} value={i}>
                  {r.artist}
                  {r.year ? ` (${r.year})` : ''}
                  {r.annotated ? ' · synced' : ''}
                </option>
              ))}
            </select>
          )}
          {timing && timing.sections.length > 1 && (
            <select
              aria-label="Which chorus of the recording"
              value={chorus}
              onChange={e => {
                setChorus(Number(e.target.value));
                resetCallResponse();
              }}
              className={selectClass}
            >
              {timing.sections.map((s, i) => (
                <option key={`${s.name}-${i}`} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div ref={hostRef} className="aspect-video w-full overflow-hidden rounded-inset border border-border bg-muted" />
        {!syncedTiming && formBars > 0 && (
          // No bar timings in the data: you set bar 1 and the tempo, the app spaces the bars evenly
          <div className="flex flex-col gap-2 rounded-inset border border-border p-3">
            <small className="text-muted-foreground">
              {approximate
                ? 'Timing is approximate: bars are spaced from your start point and tempo. If the highlight drifts, nudge them.'
                : 'This recording has no bar timings. Play to where the head starts and press "Bar 1 is here", then set the tempo (tap along). Until then, loop by hand with A and B.'}
            </small>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                size="xs"
                variant="outline"
                disabled={!ready}
                onClick={() => saveApprox({ ...approx, start: playerRef.current?.getCurrentTime() ?? 0 })}
              >
                Bar 1 is here
              </Button>
              {approx.start !== null && (
                <>
                  <span className="text-xs text-muted-foreground">at {approx.start.toFixed(2)}s</span>
                  <Button size="xs" variant="ghost" aria-label="Start earlier" onClick={() => saveApprox({ ...approx, start: approx.start! - 0.1 })}>
                    −0.1s
                  </Button>
                  <Button size="xs" variant="ghost" aria-label="Start later" onClick={() => saveApprox({ ...approx, start: approx.start! + 0.1 })}>
                    +0.1s
                  </Button>
                </>
              )}
              <span className="ml-2 text-xs text-muted-foreground">Tempo</span>
              <Button size="xs" variant="ghost" aria-label="Slower" onClick={() => saveApprox({ ...approx, bpm: approx.bpm - 1 })}>
                −
              </Button>
              <span className="text-xs font-medium tabular-nums">{approx.bpm} bpm</span>
              <Button size="xs" variant="ghost" aria-label="Faster" onClick={() => saveApprox({ ...approx, bpm: approx.bpm + 1 })}>
                +
              </Button>
              <Button size="xs" variant="outline" onClick={e => tapTempo(e.timeStamp)}>
                Tap
              </Button>
            </div>
          </div>
        )}
        {formBars === 0 && (
          <small className="text-muted-foreground">
            No chord changes for this tune yet, so there&apos;s no form to pick parts from. Loop any stretch by hand: press
            A where it starts and B where it ends.
          </small>
        )}
      </section>

      {/* Transport: play the loop, speed, call and response */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={togglePlay} disabled={!ready}>
            {playing || waiting ? <Pause aria-hidden /> : <Play aria-hidden />}
            {playing || waiting ? 'Pause' : loopTimes ? 'Play the loop' : 'Play'}
          </Button>
          {!timing && (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!ready}
                onClick={() => setManualLoop(l => ({ ...l, a: playerRef.current?.getCurrentTime() ?? null }))}
              >
                A{manualLoop.a !== null ? ` ${manualLoop.a.toFixed(1)}s` : ''}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!ready || manualLoop.a === null}
                onClick={() => setManualLoop(l => ({ ...l, b: playerRef.current?.getCurrentTime() ?? null }))}
              >
                B{manualLoop.b !== null ? ` ${manualLoop.b.toFixed(1)}s` : ''}
              </Button>
              {(manualLoop.a !== null || manualLoop.b !== null) && (
                <Button size="sm" variant="ghost" onClick={() => setManualLoop({ a: null, b: null })}>
                  <X aria-hidden />
                  Clear loop
                </Button>
              )}
            </>
          )}
          <div className="flex gap-1" role="group" aria-label="Speed">
            {LADDER.map(r => (
              <Button key={r} size="xs" variant={rate === r ? 'secondary' : 'ghost'} aria-pressed={rate === r} onClick={() => setRate(r)}>
                {r}×
              </Button>
            ))}
          </div>
          {timing && loop && (
            <Button
              size="sm"
              variant={callResponse ? 'secondary' : 'outline'}
              aria-pressed={callResponse}
              onClick={() => {
                setCallResponse(c => !c);
                resetCallResponse();
              }}
            >
              <Repeat aria-hidden />
              Call and response
            </Button>
          )}
        </div>
        {waiting && (
          <p className="rounded-inset bg-primary/10 px-3 py-2 text-sm font-medium text-primary" role="status">
            Your turn: play those 2 bars back.
          </p>
        )}

        {/* Tempo ladder for this part */}
        {part && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Tempo ladder</span>
            {LADDER.map((r, i) => (
              <Badge key={r} variant={ladder && ladder.rung === i ? 'default' : ladder && ladder.rung > i ? 'secondary' : 'outline'}>
                {r}×
              </Badge>
            ))}
            {ladder && ladder.rung === LADDER.length - 1 && ladder.clean >= CLEAN_TO_STEP ? (
              <span className="text-primary">Clean at full speed</span>
            ) : ladder ? (
              <span className="text-muted-foreground">
                clean {ladder.clean} of {CLEAN_TO_STEP} at {LADDER[ladder.rung]}×
              </span>
            ) : null}
            {ladder ? (
              <>
                <Button size="xs" variant="outline" onClick={markClean}>
                  <Check aria-hidden />
                  Clean
                </Button>
                <Button size="xs" variant="ghost" onClick={() => saveLadder(null)}>
                  Reset
                </Button>
              </>
            ) : (
              <Button size="xs" variant="outline" onClick={() => saveLadder({ rung: 0, clean: 0 })}>
                Start at 0.5×
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Chart of the part, written pitch */}
      {chartBars.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3>Changes · written for Eb alto</h3>
            {focus ? (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setFocus(null);
                  resetCallResponse();
                }}
              >
                Back to the whole part
              </Button>
            ) : (
              timing && <small className="text-muted-foreground">Tap a bar to loop it with the next one</small>
            )}
          </div>
          <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {chartBars.map(b => {
              const inFocus = focus && b.formBar >= focus.startBar && b.formBar <= focus.endBar;
              const symbols = b.chords.map(c => writtenChord(c)?.symbol ?? c);
              const guides = stage === 'Improv' ? b.chords.map(c => writtenChord(c)?.guideTones.join(' ') ?? '').filter(Boolean) : [];
              return (
                <li key={b.formBar}>
                  <button
                    type="button"
                    disabled={!timing}
                    onClick={() => {
                      const f = { startBar: b.formBar, endBar: Math.min(b.formBar + 1, part!.endBar) };
                      setFocus(f);
                      resetCallResponse();
                      const t = timeOfFormBar(f.startBar);
                      if (t !== null) playerRef.current?.seekTo(t, true);
                    }}
                    className={cn(
                      'flex min-h-16 w-full flex-col items-start gap-0.5 rounded-inset border px-2.5 py-2 text-left transition-colors',
                      b.formBar === currentFormBar ? 'border-primary bg-primary/10' : 'border-border',
                      inFocus && 'ring-2 ring-ring',
                      timing && 'hover:bg-muted'
                    )}
                  >
                    <small className="text-muted-foreground">{b.formBar}</small>
                    <span className={cn('text-sm font-medium', b.continued ? 'text-muted-foreground' : 'text-foreground')}>
                      {symbols.join('  ') || '—'}
                    </span>
                    {guides.length > 0 && <small className="text-primary">{guides.join(' | ')}</small>}
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Progress on this part */}
      {part && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant={partLearned ? 'secondary' : 'default'} onClick={toggleLearned}>
            <Check aria-hidden />
            {partLearned ? 'Learned · undo' : 'Part learned'}
          </Button>
          <small className="text-muted-foreground">
            {learned.size} of {parts.length} parts learned
            {!segmentsInDb && ' · saved on this device'}
          </small>
        </div>
      )}
    </div>
  );
}
