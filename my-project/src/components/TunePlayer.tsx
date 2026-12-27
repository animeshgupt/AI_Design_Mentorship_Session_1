'use client';

// The tune tools in the session player, organised as a learning ladder (src/lib/tuneLadder.ts):
// Listen → Sing → Melody by ear → Roots → Guide tones → Arpeggios → Over the recording →
// Other keys → Improv → Review. Code picks today's rung and part; you can pick any other.
//
// Each rung presets the tools: which bars loop (a part, the whole form, or the whole recording
// for Listen), whether the chart is shown (hidden for the by-ear and memory rungs) and what it
// shows (chords, roots, a guide-tone line, arpeggios). The recording keeps playing: call and response (a phrase, then the same
// time for you) is off until you turn it on. A session does one NEW step, then a short RECAP of the last one
// finished before today; at most 2 new steps a day. "Mark step done" asks how it went: 1–2 keeps the
// step for next time, 4–5 offers one more. Listening is homework between sessions. The
// form strip shows each part's progress; tap a part or drag across bars to loop something else.
//
// Timings come from annotated recordings (JSIR / JAAH). A recording without them still plays,
// with a manual A–B loop.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, CircleDashed, ExternalLink, Eye, EyeOff, Headphones, Maximize2, Mic, Pause, Play, Repeat, RotateCcw, Square, X } from 'lucide-react';
import { Button, textLink } from '@/components/ui/button';
import { Segment, Segmented } from '@/components/ui/segmented';
import { Stepper } from '@/components/ui/stepper';
import { cn } from '@/lib/utils';
import { guideStages } from '@/lib/tuneGuide';
import { writtenChord } from '@/lib/chords';
import { readableLabel, writtenKey, type Tune } from '@/lib/tunes';
import { formParts, type FormPart } from '@/lib/tuneStage';
import { writtenKeyName } from '@/lib/notation';
import { leadSheet } from '@/lib/leadSheet';
import {
  chordTools,
  chordsOfBars,
  dayKey,
  ladderState,
  learningParts,
  NEW_STEPS_PER_DAY,
  stepText,
  OTHER_KEY_SHIFTS,
  progressKey,
  REVIEW_DAYS,
  REVIEW_NAME,
  reviewRung,
  RUNGS,
  rungOf,
  transposeChord,
  WHOLE,
  type ProgressRow,
  type RungId,
  type Span,
  type Step,
} from '@/lib/tuneLadder';
import { usePracticeData } from '@/components/PracticeData';
import { CoachSuggestion, useAfterRung } from '@/components/CoachNotes';
import LeadSheet from '@/components/LeadSheet';
import { useHeardMelody } from '@/components/useHeardMelody';
import RunFeedback from '@/components/RunFeedback';
import { usePatternAudio } from '@/components/usePatternAudio';
import { useScoredRun } from '@/components/useScoredRun';
import { chordTargets, scoreChordRun, type ChordRunMode, type ChordRunScore } from '@/lib/chordRun';
import { loadYouTubeApi, markUnplayable, playableOrder, UNPLAYABLE_CODES, type YTPlayer } from '@/lib/youtubePlayer';
import { personStorage } from '@/lib/personStorage';

// ---------- data ----------
type Timing = {
  beatsPerBar: number;
  bars: number[]; // downbeat seconds
  end: number;
  chords: string[]; // concert, per bar; "" = chord continues
  sections: { name: string; bar: number }[];
};

const LADDER = [0.5, 0.75, 1];
const LARGE_VIDEO_KEY = 'jazz-coach:large-video';
const CLEAN_TO_STEP = 2;
const chordsIn = (bar: string) => bar.split(/\s+/).filter(t => t && t !== '%');
const barsText = (p: Span) => (p.startBar === p.endBar ? `bar ${p.startBar}` : `bars ${p.startBar}–${p.endBar}`);
const partKey = (p: { startBar: number; endBar: number }) => `${p.startBar}-${p.endBar}`;

const selectClass =
  'rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

// The player's controls sit on one grid of equal halves, all one height, so their edges line up.
// An odd one out at the end takes the whole row.
const halves = 'grid grid-cols-2 gap-2 [&>:last-child:nth-child(odd)]:col-span-2';

type ChartMode = 'chords' | 'roots' | 'guides' | 'arpeggios';

// What each rung asks for and how it sets up the tools
const RUNG_SETUP: Record<RungId | 'review', { chart: ChartMode | 'hidden'; loop: 'part' | 'form' | 'none' }> = {
  listen: { chart: 'chords', loop: 'none' },
  sing: { chart: 'chords', loop: 'part' },
  melody: { chart: 'hidden', loop: 'part' },
  roots: { chart: 'roots', loop: 'part' },
  guides: { chart: 'guides', loop: 'part' },
  arpeggios: { chart: 'arpeggios', loop: 'part' },
  recording: { chart: 'hidden', loop: 'form' },
  keys: { chart: 'roots', loop: 'form' },
  improv: { chart: 'guides', loop: 'part' },
  review: { chart: 'hidden', loop: 'form' },
};

/** The step as one task: what to do, and how. `gaps`: you turned on call and response. */
function task(rung: RungId | 'review', part: Span | null, gaps: boolean): { title: string; how: string } {
  const where = part ? barsText(part) : 'the tune';
  switch (rung) {
    case 'listen':
      return { title: 'Listen to the whole tune', how: `Press Play and just listen, horn down. ${LISTENS_NEEDED} times, on at least ${RECORDINGS_NEEDED} recordings.` };
    case 'sing':
      return {
        title: `Sing ${where}`,
        how: gaps ? 'Press Play. After each phrase the recording stops: sing it back.' : 'Press Play and sing along until you know it by heart. It repeats until you stop it.',
      };
    case 'melody':
      return {
        title: `Play ${where} by ear`,
        how: gaps ? 'Press Play. After each phrase the recording stops: play it back on your horn.' : 'Press Play and find the melody on your horn, along with the recording. It repeats until you stop it.',
      };
    case 'roots':
      return { title: `Play the roots of ${where}`, how: 'Press Play and hold the root of each chord, in half notes, along with the recording.' };
    case 'guides':
      return { title: `Play the guide tones of ${where}`, how: 'Press Play and hold the note under each chord, along with the recording.' };
    case 'arpeggios':
      return { title: `Play the arpeggios of ${where}`, how: 'Press Play and run up the notes under each chord, along with the recording.' };
    case 'recording':
      return { title: 'Play the whole melody from memory', how: 'Press Play and play along with the recording.' };
    case 'keys':
      return { title: 'Play the tune in two new keys', how: 'Press Play roots, then Play guide tones. The click counts you in.' };
    case 'improv':
      return { title: `Improvise over ${where}`, how: 'Press Play. Land on the note under each chord on beat 1, then fill in with chord tones.' };
    case 'review':
      return { title: 'Play the whole tune from memory', how: 'Press Play. Play the melody, then improvise a chorus.' };
  }
}

const LISTENS_NEEDED = 3;
const RECORDINGS_NEEDED = 2;

export default function TunePlayer({
  tuneId,
  startStep,
  sheet,
  ownSheet = false,
  addSheet,
}: {
  tuneId: string;
  itemId?: string;
  /** The adaptive coach's step for today (repeat or step back); none: the ladder's next */
  startStep?: { rung: string; part: Span | null };
  /** The sheet music, shown where the chart goes. Everything else stays put, and keeps playing. */
  sheet?: ReactNode;
  /** `sheet` holds a page you attached. Without one the app writes the sheet, to match the recording. */
  ownSheet?: boolean;
  /** The button that attaches your own page instead. */
  addSheet?: ReactNode;
}) {
  const coachTip = useAfterRung();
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
  // Ladder progress: rows from tune_progress (or this device, until that table exists)
  const [rows, setRows] = useState<ProgressRow[]>([]);
  const { refresh: refreshPractice } = usePracticeData(); // ladder progress feeds goal progress
  const [progressInDb, setProgressInDb] = useState(false);
  const [saving, setSaving] = useState(false);
  // A rung + part you picked; null: the ladder's next step
  const [picked, setPicked] = useState<{ rung: RungId | 'review'; part: Span | null } | null>(
    startStep && rungOf(startStep.rung) ? { rung: startStep.rung as RungId, part: startStep.part } : null
  );
  const [stageIndex, setStageIndex] = useState(0); // where you are in the step's guided stages
  const [peek, setPeek] = useState(false); // show a hidden chart anyway
  // The video small beside the step, or large (remembered on this device)
  // (The player only renders after a tap — never in the server HTML — so it can read storage here.)
  const [largeVideo, setLargeVideoState] = useState(() => {
    try {
      return localStorage.getItem(LARGE_VIDEO_KEY) === 'on';
    } catch {
      return false;
    }
  });
  function setLargeVideo(on: boolean) {
    setLargeVideoState(on);
    try {
      localStorage.setItem(LARGE_VIDEO_KEY, on ? 'on' : 'off');
    } catch {}
  }
  // Everything but play, speed and scoring, folded away: a step has one thing to press
  const [showOptions, setShowOptions] = useState(false);
  // The full list of ladder steps, folded away behind "Step 4 of 10"
  const [showSteps, setShowSteps] = useState(false);
  // Recording ids, one per full listen (kept on this device)
  // Today's flow: the new step → how did it go → a short recap → wrap-up
  const [flow, setFlow] = useState<'new' | 'rate' | 'recap' | 'wrap'>('new');
  const [lastRating, setLastRating] = useState<number | null>(null);
  const [override, setOverride] = useState(false); // past the 2-a-day cap, on purpose
  const [listens, setListens] = useState<string[]>(() => {
    try {
      return typeof window === 'undefined' ? [] : JSON.parse(personStorage.getItem(`tune-listens:${tuneId}`) ?? '[]');
    } catch {
      return [];
    }
  });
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
  const phraseFrom = useRef<number | null>(null); // call and response: the form bar this phrase starts on
  const fromTop = useRef(false); // a new stage: Play starts at its first bar
  const jumpedAt = useRef(0); // when the loop last went back to its start
  const crTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endedRef = useRef<string | null>(null); // the recording whose end was last counted
  const listensRef = useRef<string[]>(listens); // latest listens, for the polling loop
  const listenedRef = useRef(false); // Listen rung already ticked
  const addListenRef = useRef<(id: string) => void>(() => {}); // the polling loop counts full plays through this

  // ----- load the tune, its learned parts, and the chosen recording's timings -----
  useEffect(() => {
    fetch('/api/tunes')
      .then(r => r.json())
      .then(j => {
        const t: Tune | undefined = j.tunes?.find((x: Tune) => x.id === tuneId);
        if (!t) throw new Error('Tune not found');
        setTune(t);
        // Synced recordings first, and any that refused to play here before go last
        const order = playableOrder(t.recordings.map(r => r.youtubeId), i => !!t.recordings[i].annotated);
        setRecIndex(order[0] ?? 0);
      })
      .catch(e => setLoadError(e.message || 'Could not load the tune'));
  }, [tuneId]);

  const localKey = `tune-progress:${tuneId}`;
  const listensKey = `tune-listens:${tuneId}`;
  useEffect(() => {
    // This device's rungs, plus parts marked "learned" in the old player (kept on this device
    // as "tune-segments:<id>", "start-end" keys), which count as Sing + Melody done
    const oldKey = `tune-segments:${tuneId}`;
    const local = (): ProgressRow[] => {
      const read = (k: string) => {
        try {
          return JSON.parse(personStorage.getItem(k) ?? '[]');
        } catch {
          return [];
        }
      };
      const mine: ProgressRow[] = read(localKey);
      const old: ProgressRow[] = (read(oldKey) as string[]).flatMap(k => {
        const [startBar, endBar] = k.split('-').map(Number);
        if (!Number.isInteger(startBar) || !Number.isInteger(endBar)) return [];
        return ['sing', 'melody'].map(rung => ({ tuneId, startBar, endBar, rung, completedAt: new Date(0).toISOString() }));
      });
      const keys = new Set(mine.map(r => progressKey(r.rung, r)));
      return [...mine, ...old.filter(r => !keys.has(progressKey(r.rung, r)))];
    };
    const merge = (a: ProgressRow[], b: ProgressRow[]) => {
      const keys = new Set(a.map(r => progressKey(r.rung, r)));
      return [...a, ...b.filter(r => !keys.has(progressKey(r.rung, r)))];
    };
    fetch(`/api/tunes/progress?tuneId=${encodeURIComponent(tuneId)}`)
      .then(r => r.json())
      .then(async j => {
        if (j.error) throw new Error(j.error);
        setProgressInDb(!!j.configured);
        const server: ProgressRow[] = j.rows ?? [];
        const mine = local();
        if (!j.configured) return setRows(merge(mine, server));
        // The table exists: move anything kept on this device into it, once
        const serverKeys = new Set(server.map(r => progressKey(r.rung, r)));
        const toSave = mine.filter(r => !serverKeys.has(progressKey(r.rung, r)));
        setRows(merge(server, toSave));
        if (!toSave.length) return;
        const results = await Promise.all(
          toSave.map(r =>
            fetch('/api/tunes/progress', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tuneId, startBar: r.startBar, endBar: r.endBar, rung: r.rung, done: true }),
            })
              .then(res => res.ok)
              .catch(() => false)
          )
        );
        if (results.every(Boolean)) {
          personStorage.removeItem(localKey);
          personStorage.removeItem(oldKey);
        }
      })
      .catch(() => setRows(local()));
  }, [tuneId, localKey]);

  const recording = tune?.recordings[recIndex];
  const [skipNote, setSkipNote] = useState('');
  const failedHere = useRef(new Set<string>());
  const onUnplayableRef = useRef<(id: string) => void>(() => {});
  // Kept current in an effect, so the player's error handler sees the latest state
  useEffect(() => {
    onUnplayableRef.current = (id: string) => {
      if (!tune) return;
      markUnplayable(id);
      failedHere.current.add(id);
      const failedName = tune.recordings[recIndex]?.artist ?? 'That recording';
      const order = playableOrder(tune.recordings.map(r => r.youtubeId), i => !!tune.recordings[i].annotated);
      const next = order.find(i => !failedHere.current.has(tune.recordings[i].youtubeId));
      if (next === undefined) {
        setSkipNote(`None of these recordings will play here. Open one on YouTube instead.`);
        return;
      }
      setSkipNote(`${failedName} won't play here, switched to ${tune.recordings[next].artist}.`);
      chooseRecording(next);
    };
  });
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
      return JSON.parse(personStorage.getItem(approxKey) ?? 'null') ?? { start: null, bpm: defaultBpm };
    } catch {
      return { start: null, bpm: defaultBpm };
    }
  }, [approxKey, approxSettings, defaultBpm]);
  function saveApprox(next: { start: number | null; bpm: number }) {
    if (!approxKey) return;
    const clean = { start: next.start === null ? null : Math.max(0, Math.round(next.start * 100) / 100), bpm: Math.min(400, Math.max(30, Math.round(next.bpm))) };
    setApproxSettings(s => ({ ...s, [approxKey]: clean }));
    personStorage.setItem(approxKey, JSON.stringify(clean));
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
  const lparts = useMemo(() => (tune ? learningParts(tune.chordChanges) : []), [tune]);
  const ladder = useMemo(() => (tune && formBars ? ladderState(tune.chordChanges, rows) : null), [tune, formBars, rows]);
  // Today's recap: the last step finished before today
  const recap = useMemo(() => {
    if (!tune || !formBars) return null;
    const today = dayKey(new Date());
    return ladderState(tune.chordChanges, rows.filter(r => dayKey(r.completedAt) < today)).recap;
  }, [tune, formBars, rows]);
  const capped = !!ladder && ladder.newToday >= NEW_STEPS_PER_DAY && !override;
  const doneKeys = useMemo(() => new Set(rows.map(r => progressKey(r.rung, r))), [rows]);
  // The learning part a bar range belongs to: a repeated A counts as the first A
  const learningPartOf = useCallback(
    (span: Span): FormPart | null => {
      const exact = parts.find(p => p.startBar === span.startBar && p.endBar === span.endBar);
      return exact ? lparts.find(l => l.label === exact.label) ?? null : null;
    },
    [parts, lparts]
  );

  // Today's step: the one you picked, else the ladder's next, else a review once it's all done
  const nextStep: Step | null = ladder?.next ?? null;
  const rungId: RungId | 'review' = picked?.rung ?? nextStep?.rung.id ?? 'review';
  const rungScope = rungId === 'review' ? 'tune' : rungOf(rungId)!.scope;
  const stepPart: FormPart | null =
    rungScope === 'tune'
      ? null
      : picked?.part
        ? learningPartOf(picked.part) ?? lparts[0] ?? null
        : nextStep?.part ?? lparts[0] ?? null;
  const setup = RUNG_SETUP[rungId];
  const wholeForm: Span | null = formBars ? { startBar: 1, endBar: formBars } : null;
  const stepSpan: Span | null = setup.loop === 'part' ? stepPart : setup.loop === 'form' ? wholeForm : null;
  const part = partChoice ?? stepSpan; // the bars shown and looped (a drag in the form strip overrides)
  const stepDoneKey =
    rungId === 'review' ? null : progressKey(rungId, rungScope === 'tune' ? WHOLE : stepPart ?? WHOLE);
  const stepDone = !!stepDoneKey && doneKeys.has(stepDoneKey);
  // Sing and Melody by ear go through a few short stages. Bars you chose yourself are yours to play.
  const guided = flow === 'new' && !stepDone && !capped && !partChoice && !!timing;
  const stages = useMemo(() => (guided ? guideStages(rungId, stepPart) : []), [guided, rungId, stepPart]);
  const stage = stages[Math.min(stageIndex, stages.length - 1)] ?? null;
  const loop = focus ?? stage?.bars ?? part;
  const chartShown = setup.chart !== 'hidden' || peek || rungId === 'keys';
  const chartMode: ChartMode = setup.chart === 'hidden' ? 'chords' : setup.chart;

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
          // Won't play on other sites (or is gone): try the next recording, quietly
          onError: e => {
            if (cancelled || !UNPLAYABLE_CODES.has(e.data)) return;
            onUnplayableRef.current(videoId);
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

  // Call and response takes a phrase at a time: 4 bars, or 2 where those last 4 seconds. Two bars of
  // a fast tune are over in 2 or 3 seconds, too short to hear what to play back.
  const twoBars = timing && loop ? (timeOfFormBar(loop.startBar + 2) ?? 0) - (timeOfFormBar(loop.startBar) ?? 0) : 0;
  const phraseBars = twoBars / rate >= 4 ? 2 : 4;

  // Poll the playhead: keep the loop, run call and response, light the current bar.
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      const t = p.getCurrentTime();
      setNow(t);
      setPlaying(p.getPlayerState() === 1);
      if (p.getPlayerState() === 0 && videoId && endedRef.current !== videoId) {
        endedRef.current = videoId; // count this play-through once
        addListenRef.current(videoId);
      }
      if (p.getPlayerState() === 1) endedRef.current = null;
      if (p.getPlayerState() !== 1) return;
      if (crTimer.current) return; // your turn: the player can take a moment to pause
      if (callResponse && timing && loop && loopTimes) {
        const from = (phraseFrom.current ??= loop.startBar);
        const next = Math.min(from + phraseBars, loop.endBar + 1);
        const pauseAt = timeOfFormBar(next);
        const phraseStart = timeOfFormBar(from);
        if (pauseAt !== null && phraseStart !== null && t >= pauseAt - 0.03 && t < loopTimes.b + 1) {
          p.pauseVideo();
          setWaiting(true);
          const gapMs = ((pauseAt - phraseStart) / rate) * 1000;
          crTimer.current = setTimeout(() => {
            crTimer.current = null;
            const again = next > loop.endBar; // that was the last phrase: back to the first
            phraseFrom.current = again ? loop.startBar : next;
            setWaiting(false);
            if (again) playerRef.current?.seekTo(loopTimes.a, true);
            playerRef.current?.playVideo();
          }, gapMs);
          return;
        }
      }
      // Once per time round: until the video has moved it still gives the old time, and asking
      // again would make it load again
      if (loopTimes && (t >= loopTimes.b - 0.03 || t < loopTimes.a - 1) && Date.now() - jumpedAt.current > 1000) {
        jumpedAt.current = Date.now();
        p.seekTo(loopTimes.a, true);
        phraseFrom.current = null;
      }
    }, 80);
    return () => clearInterval(id);
  }, [ready, loopTimes, callResponse, phraseBars, timing, loop, timeOfFormBar, rate, videoId]);

  function stopWaiting() {
    if (crTimer.current) clearTimeout(crTimer.current);
    crTimer.current = null;
    setWaiting(false);
  }
  // Changing the loop or turning call and response off resets the phrase counter
  function resetCallResponse() {
    phraseFrom.current = null;
    stopWaiting();
  }
  useEffect(() => () => {
    if (crTimer.current) clearTimeout(crTimer.current);
  }, []);

  function playFromLoopStart() {
    const p = playerRef.current;
    if (!p) return;
    if (loopTimes) p.seekTo(loopTimes.a, true);
    fromTop.current = false;
    phraseFrom.current = null;
    p.playVideo();
  }

  function togglePlay() {
    const p = playerRef.current;
    if (!p) return;
    stopRunRef.current(); // one thing plays at a time
    if (playing || waiting) {
      stopWaiting();
      p.pauseVideo();
    } else if (loopTimes && (fromTop.current || now < loopTimes.a || now >= loopTimes.b)) playFromLoopStart();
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
      return JSON.parse(personStorage.getItem(key) ?? 'null');
    } catch {
      return null;
    }
  }
  const tempo = ladderOf(part);
  const tempoText =
    tempo &&
    (tempo.rung === LADDER.length - 1 && tempo.clean >= CLEAN_TO_STEP
      ? 'clean at full speed'
      : `clean ${tempo.clean} of ${CLEAN_TO_STEP} at ${LADDER[tempo.rung]}×`);
  const ladderKey = part ? ladderKeyOf(part) : null;
  function saveLadder(next: { rung: number; clean: number } | null) {
    if (ladderKey) setLadders(l => ({ ...l, [ladderKey]: next }));
    if (ladderKey) {
      if (next) personStorage.setItem(ladderKey, JSON.stringify(next));
      else personStorage.removeItem(ladderKey);
    }
    if (next) setRate(LADDER[next.rung]);
  }
  // A scored run was clean: count it at the speed it was played. One at a slower speed than the
  // part has reached changes nothing.
  function cleanAtSpeed() {
    const at = LADDER.indexOf(rate);
    const l = tempo ?? { rung: 0, clean: 0 };
    if (at < l.rung) return;
    const n = (at === l.rung ? l.clean : 0) + 1;
    if (n >= CLEAN_TO_STEP && at < LADDER.length - 1) saveLadder({ rung: at + 1, clean: 0 });
    else saveLadder({ rung: at, clean: Math.min(n, CLEAN_TO_STEP) });
  }
  function markClean() {
    const l = tempo ?? { rung: 0, clean: 0 };
    const clean = l.clean + 1;
    if (clean >= CLEAN_TO_STEP && l.rung < LADDER.length - 1) saveLadder({ rung: l.rung + 1, clean: 0 });
    else saveLadder({ rung: l.rung, clean: Math.min(clean, CLEAN_TO_STEP) });
  }

  // ----- the ladder -----
  function addListen(id: string) {
    const next = [...listensRef.current, id];
    listensRef.current = next;
    setListens(next);
    personStorage.setItem(listensKey, JSON.stringify(next));
    // Listening done (3 plays, 2+ recordings): tick the Listen rung once
    if (!listenedRef.current && next.length >= LISTENS_NEEDED && new Set(next).size >= RECORDINGS_NEEDED) {
      listenedRef.current = true;
      void saveRung('listen', WHOLE, true);
    }
  }
  useEffect(() => {
    addListenRef.current = addListen;
  });
  const listenRecordings = new Set(listens).size;
  const listenedEnough = listens.length >= LISTENS_NEEDED && listenRecordings >= RECORDINGS_NEEDED;

  // Another stage: its bars and speed, paused, so you can read it and pick up your horn
  function goToStage(i: number) {
    setStageIndex(i);
    setRate(stages[i].rate);
    setFocus(null);
    resetCallResponse();
    playerRef.current?.pauseVideo();
    fromTop.current = true;
  }
  // Another step starts at its first stage, and at full speed if a stage had slowed it down
  function resetStages() {
    if (stage && stage.rate !== 1) setRate(1);
    setStageIndex(0);
  }

  // Move to a rung (and part): resets the loop and presets the tools for it
  function goTo(rung: RungId | 'review', p: Span | null) {
    setPicked({ rung, part: p });
    setPartChoice(null);
    setFocus(null);
    setPeek(false);
    resetStages();
    resetCallResponse();
  }
  // The code's next step: forget the pick so the ladder chooses
  function followLadder() {
    setPicked(null);
    setPartChoice(null);
    setFocus(null);
    setPeek(false);
    resetStages();
    resetCallResponse();
  }
  async function saveRung(rung: string, span: Span, done: boolean) {
    setSaving(true);
    const row: ProgressRow = { tuneId, startBar: span.startBar, endBar: span.endBar, rung, completedAt: new Date().toISOString() };
    const key = progressKey(rung, span);
    const next = done ? [...rows.filter(r => progressKey(r.rung, r) !== key), row] : rows.filter(r => progressKey(r.rung, r) !== key);
    setRows(next);
    try {
      const res = await fetch('/api/tunes/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tuneId, startBar: span.startBar, endBar: span.endBar, rung, done }),
      });
      const j = await res.json();
      if (!res.ok || !j.configured) throw new Error();
      setProgressInDb(true);
      refreshPractice();
    } catch {
      setProgressInDb(false);
      personStorage.setItem(localKey, JSON.stringify(next));
    } finally {
      setSaving(false);
    }
  }

  // "Mark step done": this rung is done for this part (or the whole tune); go on to the next step
  async function gotIt() {
    if (rungId === 'review') {
      const n = (ladder?.reviewsDone ?? 0) + 1;
      if (n <= REVIEW_DAYS.length) await saveRung(reviewRung(n), WHOLE, true);
      followLadder();
      setFlow('wrap');
      return;
    }
    setFlow('rate');
  }
  // How did it go: 1–2 keeps the step for next time; 3+ saves it, then the recap
  async function rateStep(r: number) {
    setLastRating(r);
    const span = rungScope === 'tune' ? WHOLE : stepPart ?? WHOLE;
    const justDid = progressKey(rungId, span);
    if (r >= 3) await saveRung(rungId, span, true);
    else coachTip.ask({ tuneId, rating: r });
    const recapKey = recap ? progressKey(recap.rung.id, recap.part ?? WHOLE) : null;
    if (r >= 3 && recap && recapKey !== justDid) {
      goTo(recap.rung.id, recap.part);
      setFlow('recap');
    } else {
      followLadder();
      setFlow('wrap');
    }
  }
  function recapDone() {
    followLadder();
    setFlow('wrap');
  }
  function keepGoing() {
    followLadder();
    setOverride(o => o || (ladder?.newToday ?? 0) >= NEW_STEPS_PER_DAY);
    setFlow('new');
  }
  function undoStep() {
    if (stepDoneKey && rungId !== 'review') saveRung(rungId, rungScope === 'tune' ? WHOLE : stepPart ?? WHOLE, false);
  }

  // How far a rung is: done / partly / not, across the parts for per-part rungs
  function rungStatus(id: RungId): 'done' | 'partial' | 'none' {
    const r = rungOf(id)!;
    if (r.scope === 'tune') return doneKeys.has(progressKey(id, WHOLE)) ? 'done' : 'none';
    const n = lparts.filter(p => doneKeys.has(progressKey(id, p))).length;
    return n === 0 ? 'none' : n === lparts.length ? 'done' : 'partial';
  }
  // Per-part rungs done for one part of the form (a repeated A shows the first A's progress)
  const PART_RUNGS = RUNGS.filter(r => r.scope === 'part');
  function partProgress(p: FormPart): number {
    const lp = learningPartOf(p);
    return lp ? PART_RUNGS.filter(r => doneKeys.has(progressKey(r.id, lp))).length : 0;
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

  // The sheet the app writes: the whole form, in this recording's key and with its changes, and with
  // the melody once you've had it written out from your own file
  const heard = useHeardMelody({ on: !!sheet && !ownSheet, tuneId, youtubeId: recording?.youtubeId, timing: syncedTiming, from: chorusStart, formBars });
  const written = useMemo(() => {
    if (!tune) return null;
    if (!syncedTiming) return leadSheet(tune, null);
    const from = syncedTiming.sections[chorus]?.bar ?? 0;
    const recorded = Array.from({ length: formBars }, (_, i) => syncedTiming.chords[from + i] ?? '');
    // A chorus that opens on "the last chord carries on" needs that chord named
    for (let i = from - 1; i >= 0 && !recorded[0]; i--) recorded[0] = syncedTiming.chords[i]?.split(' ').at(-1) ?? '';
    return leadSheet(tune, recorded, syncedTiming.beatsPerBar, heard.notes);
  }, [tune, syncedTiming, chorus, formBars, heard.notes]);

  // Roots, a guide-tone line and arpeggios for the chart's chords, in order
  const chartTools = useMemo(() => {
    const flat = chartBars.flatMap(b => (b.continued ? [] : b.chords));
    const tools = chordTools(flat);
    let i = 0;
    return chartBars.map(b => (b.continued ? [] : b.chords.map(() => tools[i++])));
  }, [chartBars]);

  // Other keys: the whole form's roots and guide tones, moved to two keys
  const otherKeys = useMemo(() => {
    if (!tune || rungId !== 'keys') return [];
    const m = /^([A-G][#b]?) (major|minor)$/.exec(tune.concertKey ?? '');
    return OTHER_KEY_SHIFTS.map(shift => {
      const chords = chordsOfBars(tune.chordChanges, WHOLE).map(c => transposeChord(c.chord, shift));
      const tools = chordTools(chords);
      const keyRoot = m ? transposeChord(m[1], shift) : null;
      const name = keyRoot ? writtenKeyName(keyRoot, m![2] === 'minor') : null;
      // Bar by bar too, for a scored run
      const flat = chordTools(tune.chordChanges.flatMap(chordsIn).map(c => transposeChord(c, shift)));
      let i = 0;
      const bars = tune.chordChanges.map(raw => ({ raw, tools: chordsIn(raw).map(() => flat[i++]) }));
      return { name: name ? `${name} ${m![2]}` : `${shift > 0 ? 'Up' : 'Down'} ${Math.abs(shift)} half steps`, tools, bars };
    });
  }, [tune, rungId]);

  // ----- a scored run: the chart's notes with the click, heard by the mic -----
  // The recording stays paused: the mic can't tell its bass and horns from yours.
  const clicks = usePatternAudio({ samples: false });
  const scored = useScoredRun(clicks);
  const [runName, setRunName] = useState(''); // which line is being played, or was last
  const [runScore, setRunScore] = useState<ChordRunScore | null>(null);
  const [runBar, setRunBar] = useState<number | null>(null); // the form bar the click is on
  const beatsPerBar = timing?.beatsPerBar ?? (Number((tune?.timeSignature ?? '4/4').split('/')[0]) || 4);
  // The recording's own tempo over this part (else the tune's usual one), at the chosen speed
  const partSeconds = timing && part ? (timeOfFormBar(part.endBar + 1) ?? 0) - (timeOfFormBar(part.startBar) ?? 0) : 0;
  const fullBpm = timing && part && partSeconds > 0 ? ((part.endBar - part.startBar + 1) * beatsPerBar * 60) / partSeconds : defaultBpm;
  const runBpm = Math.min(400, Math.max(30, Math.round(fullBpm * rate)));

  function playScored(name: string, mode: ChordRunMode, bars: Parameters<typeof chordTargets>[0], firstBar: number, onClean?: () => void) {
    const targets = chordTargets(bars, mode, beatsPerBar);
    if (!targets.length) return;
    resetCallResponse();
    playerRef.current?.pauseVideo();
    setRunName(name);
    setRunScore(null);
    setRunBar(firstBar);
    scored.start({
      bpm: runBpm,
      beats: bars.length * beatsPerBar,
      beatsPerBar,
      onEnd: heard => {
        setRunBar(null);
        const s = scoreChordRun(targets, heard, runBpm);
        setRunScore(s);
        if (s.clean) onClean?.();
      },
    });
    runFrom.current = { bar: firstBar, last: firstBar + bars.length - 1, barSeconds: (beatsPerBar * 60) / runBpm };
  }
  const runFrom = useRef({ bar: 1, last: 1, barSeconds: 1 });
  const { running: runOn, elapsed: runElapsed, stop: stopScored } = scored;
  useEffect(() => {
    if (!runOn) return;
    const id = setInterval(() => {
      const { bar, last, barSeconds } = runFrom.current;
      setRunBar(Math.min(last, bar + Math.max(0, Math.floor(runElapsed() / barSeconds))));
    }, 80);
    return () => clearInterval(id);
  }, [runOn, runElapsed]);
  function stopRun() {
    stopScored();
    setRunBar(null);
  }
  // Another step, part or recording: a run or score for the old one no longer fits
  const runContext = `${rungId}:${loop ? partKey(loop) : ''}:${recIndex}:${chorus}`;
  const stopRunRef = useRef(stopRun);
  useEffect(() => {
    stopRunRef.current = stopRun;
  });
  useEffect(() => {
    return () => {
      stopRunRef.current();
      setRunScore(null);
    };
  }, [runContext]);

  function playChart() {
    if (!loop || chartMode === 'chords') return;
    const shown = chartBars.map((b, i) => ({ bar: b.formBar, tools: chartTools[i], raw: tune?.chordChanges[b.formBar - 1] }));
    playScored(
      'chart',
      chartMode,
      shown.filter(b => b.bar >= loop.startBar && b.bar <= loop.endBar),
      loop.startBar,
      focus ? undefined : cleanAtSpeed // two bars on their own aren't the whole part
    );
  }
  const runButton = (name: string, label: string, onPlay: () => void, main = false) =>
    scored.running && runName === name ? (
      <Button onClick={stopRun}>
        <Square aria-hidden />
        Stop
      </Button>
    ) : (
      <Button variant={main ? 'default' : 'outline'} disabled={scored.running} onClick={onPlay} aria-label={`${label} with the click, scored by the mic`}>
        <Mic aria-hidden />
        {label}
      </Button>
    );
  const runLine = (
    <RunFeedback
      running={scored.running}
      mic={scored.mic}
      result={
        runScore && {
          clean: runScore.clean,
          text: runScore.played
            ? `${runScore.right} of ${runScore.total} notes in time${runScore.clean ? ' · clean' : ''}`
            : "Didn't catch enough notes to score that one.",
        }
      }
      prompt="Listening… play after the count-in."
      fallback={rungId === 'keys' ? '' : 'Tap Clean yourself.'}
    />
  );

  if (loadError || !tune)
    return (
      <div className="flex flex-col gap-6">
        <p className={cn('text-sm', loadError ? 'text-destructive' : 'text-muted-foreground')}>{loadError || 'Loading the tune…'}</p>
        {loadError && sheet}
      </div>
    );
  const sheetShown =
    sheet && written && !ownSheet ? (
      <LeadSheet
        // Another recording or chorus: no note is picked in it yet
        key={`${recIndex}:${chorus}`}
        tune={tune}
        sheet={written}
        parts={parts}
        currentBar={currentFormBar}
        fixing={heard.fixing}
        action={
          <>
            {heard.button}
            {addSheet}
            {heard.problem}
          </>
        }
      />
    ) : (
      sheet
    );
  if (!recording?.youtubeId)
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">No recording for this tune yet.</p>
        {sheetShown}
      </div>
    );

  const recordingPicker = tune.recordings.length > 1 && (
            <select
              aria-label="Recording"
              value={recIndex}
              onChange={e => chooseRecording(Number(e.target.value))}
              className={cn(selectClass, 'h-10 w-full min-w-0 text-ellipsis pointer-coarse:h-11')}
            >
              {tune.recordings.map((r, i) => (
                <option key={`${r.youtubeId}-${i}`} value={i}>
                  {r.artist}
                  {r.year ? ` (${r.year})` : ''}
                  {r.annotated ? ' · synced' : ''}
                </option>
              ))}
            </select>
          );
  const recordingChoice = (rungId !== 'listen' && tune.recordings.length > 1) || (!!timing && timing.sections.length > 1);
  const today = task(rungId, stepPart, callResponse && (!!recording.annotated || !!timing));

  const dragRange = drag && { startBar: Math.min(drag.from, drag.to), endBar: Math.max(drag.from, drag.to) };
  // The bars that play: what you're dragging, else the two bars picked on the chart, else the part
  const shownLoop = dragRange ?? loop;
  const chartName =
    chartMode === 'roots' ? 'Roots' : chartMode === 'guides' ? 'Guide-tone line' : chartMode === 'arpeggios' ? 'Arpeggios' : 'Changes';
  const canScore = chartShown && setup.chart !== 'hidden' && setup.chart !== 'chords' && rungId !== 'keys';
  const hasChart = chartBars.length > 0;
  // The video's side is half the width when asked for, or when there's no chart to read
  const wideVideo = largeVideo || !hasChart || !chartShown;

  return (
    // The video and its controls on the left; the step and the chart you read on the right. On a phone
    // they stack: step, video, controls, chart. (Only the grid moves the video, never the page's own
    // order: that would restart the YouTube player.)
    <div className="@container flex flex-col gap-6 text-left">
      {coachTip.suggestion && (
        <CoachSuggestion
          label={coachTip.suggestion.label}
          reason={coachTip.suggestion.reason}
          onAccept={async () => {
            const s = await coachTip.accept();
            if (s?.step && rungOf(s.step.rung)) {
              goTo(s.step.rung as RungId, s.step.part);
              setFlow('new');
            }
          }}
          onDismiss={coachTip.dismiss}
        />
      )}

      <div
        className={cn(
          "grid gap-6 @2xl:grid-cols-2 @2xl:grid-rows-[auto_1fr] @2xl:gap-x-8 @2xl:[grid-template-areas:'player_step'_'player_chart']",
          !wideVideo && '@4xl:grid-cols-[minmax(0,3fr)_minmax(0,5fr)]'
        )}
      >
      {/* 1. The step — where you are on the ladder, what to do, and how it went */}
      {ladder && (
        <section aria-label="Today's step" className="@container flex min-w-0 flex-col gap-3 @2xl:[grid-area:step]">
          <div className="flex flex-col gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-3">
                <h3 className="text-2xl text-balance">
                  {flow === 'recap' ? 'Recap: ' : ''}
                  {today.title}
                </h3>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={showSteps}
                  onClick={() => setShowSteps(v => !v)}
                >
                  Step {rungId === 'review' ? RUNGS.length + 1 : RUNGS.findIndex(r => r.id === rungId) + 1} of {RUNGS.length + 1}
                  <ChevronDown className={cn('transition-transform', showSteps && 'rotate-180')} aria-hidden />
                </Button>
                {!progressInDb && <small className="text-muted-foreground">saved on this device</small>}
              </div>
              <p className="text-base text-pretty">
                {stage && <span className="mr-2 text-muted-foreground tabular-nums">{stages.indexOf(stage) + 1} of {stages.length}</span>}
                {stage?.how ?? today.how}
              </p>
            </div>
            <div>
          {flow === 'rate' ? (
            <div className="flex flex-col gap-2">
              <small className="font-medium">How did it go?</small>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Rate this step">
                {[1, 2, 3, 4, 5].map(r => (
                  <Button key={r} size="icon" variant="outline" disabled={saving} onClick={() => rateStep(r)} aria-label={`${r} of 5`}>
                    {r}
                  </Button>
                ))}
              </div>
            </div>
          ) : flow === 'recap' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={recapDone}>
                <Check aria-hidden />
                Recap done
              </Button>
              <Button variant="ghost" onClick={recapDone}>
                Skip the recap
              </Button>
            </div>
          ) : flow === 'wrap' ? (
            <div className="flex flex-col gap-2 rounded-inset bg-muted/60 px-3 py-2 text-sm">
              {lastRating !== null && lastRating <= 2 ? (
                <p>Not there yet, which is normal. It stays as your step for next time.</p>
              ) : !ladder.next ? (
                <p>Every step is done. It comes back for reviews.</p>
              ) : lastRating !== null && lastRating >= 4 && ladder.newToday < NEW_STEPS_PER_DAY ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p>Good run. Keep going with {stepText(ladder.next)}?</p>
                  <Button size="sm" variant="outline" onClick={keepGoing}>
                    Keep going
                  </Button>
                </div>
              ) : (
                <p>That&apos;s today&apos;s step. Next time: {stepText(ladder.next)}.</p>
              )}
              <Button size="sm" variant="ghost" className="self-start" onClick={() => setFlow('new')}>
                Back to the ladder
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {stepDone && rungId !== 'review' ? (
                <Button variant="outline" disabled={saving} onClick={undoStep}>
                  <Check aria-hidden />
                  Done · undo
                </Button>
              ) : capped && rungId !== 'review' ? (
                <>
                  <Button variant="outline" disabled>
                    Come back tomorrow
                  </Button>
                  <small className="text-muted-foreground">Two new steps today.</small>
                  <Button size="sm" variant="ghost" onClick={() => setOverride(true)}>
                    Do one more anyway
                  </Button>
                </>
              ) : stage && stage !== stages.at(-1) ? (
                <Button variant="outline" onClick={() => goToStage(stages.indexOf(stage) + 1)}>
                  Next
                  <ArrowRight aria-hidden />
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={saving || (rungId === 'review' && (!!ladder.next || ladder.reviewsDone >= REVIEW_DAYS.length))}
                  onClick={gotIt}
                >
                  <Check aria-hidden />
                  Mark step done
                </Button>
              )}
              {stage && stage !== stages[0] && (
                <Button variant="ghost" onClick={() => goToStage(stages.indexOf(stage) - 1)}>
                  Go back
                </Button>
              )}
              {/* One way back at a time: partway through, it's the stage before */}
              {picked && (!stage || stage === stages[0]) && (
                <Button variant="ghost" onClick={followLadder}>
                  Back to today&apos;s step
                </Button>
              )}
            </div>
          )}
            </div>
          </div>
            {showSteps && (
              <div className="flex flex-col gap-2">
            <ol className="flex flex-wrap gap-1" aria-label="Learning ladder">
              {RUNGS.map((r, n) => {
                const status = rungStatus(r.id);
                const isNow = r.id === rungId;
                return (
                  <li key={r.id}>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const firstUndone = lparts.find(p => !doneKeys.has(progressKey(r.id, p))) ?? lparts[0] ?? null;
                        goTo(r.id, r.scope === 'part' ? firstUndone : null);
                        setShowSteps(false); // picked: back to the chart
                      }}
                      aria-current={isNow ? 'step' : undefined}
                      aria-label={`Step ${n + 1} of ${RUNGS.length + 1}: ${r.name}${status === 'done' ? ', done' : status === 'partial' ? ', some parts done' : ''}`}
                      title={`${n + 1}. ${r.name}${status === 'done' ? ' · done' : status === 'partial' ? ' · some parts done' : ''}`}
                    >
                      <span className="tabular-nums">{n + 1}</span>
                      <span>{r.name}</span>
                      {status === 'done' && <Check className="text-success" aria-hidden />}
                      {status === 'partial' && <CircleDashed className="text-success" aria-hidden />}
                    </Button>
                  </li>
                );
              })}
              <li>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    goTo('review', null);
                    setShowSteps(false);
                  }}
                  aria-current={rungId === 'review' ? 'step' : undefined}
                  aria-label={`Step ${RUNGS.length + 1} of ${RUNGS.length + 1}: ${REVIEW_NAME}`}
                >
                  <span className="tabular-nums">{RUNGS.length + 1}</span>
                  <span>{REVIEW_NAME}</span>
                  {ladder.reviewsDone >= REVIEW_DAYS.length && <Check className="text-success" aria-hidden />}
                </Button>
              </li>
            </ol>
                <small className="text-muted-foreground">
                  {ladder.stage} stage · {ladder.done} of {ladder.total} done
                </small>
              </div>
            )}
            {rungId === 'listen' && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Headphones className="size-4 text-muted-foreground" aria-hidden />
                <span className={listenedEnough ? 'text-primary' : 'text-muted-foreground'}>
                  {listens.length} of {LISTENS_NEEDED} listens · {listenRecordings} of {RECORDINGS_NEEDED} recordings
                </span>
                <Button size="sm" variant="outline" disabled={!videoId} onClick={() => videoId && addListen(videoId)}>
                  <Check aria-hidden />
                  Listened to this one
                </Button>
              </div>
            )}
            {rungId === 'review' && (
              <small className="text-muted-foreground">
                {ladder.next
                  ? 'Reviews start once every step is done.'
                  : ladder.reviewsDone >= REVIEW_DAYS.length
                    ? 'All reviews done.'
                    : `Review ${ladder.reviewsDone + 1} of ${REVIEW_DAYS.length}${ladder.reviewDue ? ` · due ${ladder.reviewDue}` : ''}`}
              </small>
            )}
        </section>
      )}

        {/* 2. The video and its controls. They stay in view while a long chart scrolls. */}
        <div className="flex min-w-0 flex-col gap-3 short:md:gap-2 @2xl:sticky @2xl:top-14 @2xl:-m-1 @2xl:max-h-[calc(100dvh-var(--practice-bar-h,7rem)-4rem)] @2xl:self-start @2xl:overflow-y-auto @2xl:p-1 @2xl:[grid-area:player]">
        <section aria-label="Video" className="flex min-w-0 shrink-0 flex-col gap-2">
          <div ref={hostRef} className="aspect-video w-full shrink-0 overflow-hidden rounded-inset border border-border bg-muted short:md:aspect-auto short:md:h-[200px]" />
        {skipNote && (
          <small className="text-muted-foreground">
            {skipNote}{' '}
            {recording?.youtubeId && (
              <a href={`https://www.youtube.com/watch?v=${recording.youtubeId}`} target="_blank" rel="noreferrer" className={textLink}>
                Open on YouTube
              </a>
            )}
          </small>
        )}
        </section>

        {/* One button to start the step, then speed and scoring. The rest is under More options. */}
        <section aria-label="Player" className="flex min-w-0 flex-col gap-2 [&_[data-slot=button]]:px-2">
          <div role="group" aria-label="Playback" className={halves}>
            <Button onClick={togglePlay} disabled={!ready} variant={scored.running || rungId === 'keys' ? 'outline' : 'default'}>
              {playing || waiting ? <Pause aria-hidden /> : <Play aria-hidden />}
              {playing || waiting ? 'Pause' : !loopTimes ? 'Play the recording' : timing && loop ? `Play ${barsText(loop)}` : 'Play loop'}
            </Button>
            {focus && (
              <Button
                variant="outline"
                onClick={() => {
                  setFocus(null);
                  resetCallResponse();
                }}
              >
                <X aria-hidden />
                Whole part
              </Button>
            )}
          </div>
          {/* There before you press Play too, so nothing moves when you do */}
          {callResponse && timing && loop && (
            <p className={cn('rounded-inset px-3 py-2 text-base font-medium', waiting ? 'bg-primary/10 text-primary' : 'bg-muted/60 text-muted-foreground')} role="status">
              {waiting ? `Your turn: ${rungId === 'sing' ? 'sing' : 'play'} it back.` : playing ? 'Listen…' : "Listen first, then it's your turn."}
            </p>
          )}
          <div className={halves}>
            <Segmented role="group" aria-label="Speed">
              {LADDER.map((r, i) => (
                <Segment
                  key={r}
                  aria-pressed={rate === r}
                  onClick={() => setRate(r)}
                  className="min-w-0 flex-1 px-1 pointer-coarse:min-h-10"
                  title={part && tempo && tempo.rung > i ? `Clean at ${r}×` : undefined}
                >
                  {r}×
                  {part && tempo && tempo.rung > i && <Check aria-label="clean" />}
                </Segment>
              ))}
            </Segmented>
            {canScore && runButton('chart', `Score me at ${runBpm}`, playChart)}
          </div>
          {canScore && runLine}
          {canScore && runScore?.clean && !showOptions && tempoText && <small className="text-muted-foreground">{tempoText}</small>}
          {!recording.annotated && !timing && setup.loop !== 'none' && rungId !== 'keys' && (
            <small className="text-muted-foreground">This recording plays from the start. To loop {stepPart ? barsText(stepPart) : 'the tune'}, set it up in More options.</small>
          )}
          {/* Listening takes more than one recording, so there the picker is part of the step */}
          {rungId === 'listen' && recordingPicker}
            {rungId === 'improv' && (
              <a
                href={`https://www.youtube.com/results?${new URLSearchParams({ search_query: `${tune.title} backing track play along` })}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn('inline-flex items-center gap-1 self-start text-sm', textLink)}
              >
                Find a play-along for {tune.title}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          <Button variant="ghost" aria-expanded={showOptions} onClick={() => setShowOptions(v => !v)}>
            More options
            <ChevronDown className={cn('transition-transform', showOptions && 'rotate-180')} aria-hidden />
          </Button>
          {showOptions && (
            <div role="group" aria-label="More options" className="flex flex-col gap-4">
              {(recordingChoice || (hasChart && chartShown)) && (
              // With nothing but Larger video in it, it's gone where that button is
              <div className={cn('flex-col gap-2', recordingChoice ? 'flex' : 'hidden @4xl:flex')}>
                <small className="text-muted-foreground">Recording</small>
                <div className={halves}>
                  {rungId !== 'listen' && recordingPicker}
          {timing && timing.sections.length > 1 && (
            <select
              aria-label="Which chorus of the recording"
              value={chorus}
              onChange={e => {
                setChorus(Number(e.target.value));
                resetCallResponse();
              }}
              className={cn(selectClass, 'h-10 w-full min-w-0 text-ellipsis pointer-coarse:h-11')}
            >
              {timing.sections.map((s, i) => (
                <option key={`${s.name}-${i}`} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
              {hasChart && chartShown && (
                <Button
                  variant="outline"
                  aria-pressed={largeVideo}
                  className="hidden @4xl:inline-flex" // narrower, the video already fills its side
                  onClick={() => setLargeVideo(!largeVideo)}
                >
                  <Maximize2 aria-hidden />
                  Larger video
                </Button>
              )}
                </div>
              </div>
              )}
              <div className="flex flex-col gap-2">
                <small className="text-muted-foreground">Bars to loop</small>
          <div role="group" aria-label="Loop" className="flex flex-col gap-2">
        {parts.length > 0 && (
          // The form is the timeline: tap a part, or drag across bars, to choose the loop
          <div
            role="group"
            aria-label="Bars to loop"
            className={cn('grid gap-2 select-none', ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3'][parts.length] ?? 'grid-cols-4')}
            onPointerLeave={() => drag && setDrag(null)}
            onPointerUp={() => {
              if (dragRange) choosePart(dragRange);
              setDrag(null);
            }}
          >
            {parts.map(p => {
              const doneHere = partProgress(p);
              const isLearned = doneHere === PART_RUNGS.length;
              return (
                <div
                  key={partKey(p)}
                  className={cn('flex min-w-0 flex-col', parts.length > 3 && p.endBar - p.startBar + 1 > 12 && 'col-span-2')}
                >
                  <Button
                    variant="outline"
                    onClick={() => {
                      // Work on this part at the current rung (or its first one not done)
                      const lp = learningPartOf(p);
                      if (rungScope === 'part' && lp) goTo(rungId, lp);
                      else if (lp) goTo(PART_RUNGS.find(r => !doneKeys.has(progressKey(r.id, lp)))?.id ?? 'sing', lp);
                      else choosePart(p);
                    }}
                    aria-pressed={!!part && partKey(part) === partKey(p)}
                    title={`${doneHere} of ${PART_RUNGS.length} part steps done`}
                  >
                    {p.label}
                    {isLearned ? (
                      <Check className="text-success" aria-label="all part steps done" />
                    ) : (
                      doneHere > 0 && <span className="font-normal text-muted-foreground tabular-nums">{doneHere}/{PART_RUNGS.length}</span>
                    )}
                  </Button>
                  <div className="flex gap-px overflow-hidden px-1">
                    {Array.from({ length: p.endBar - p.startBar + 1 }, (_, i) => p.startBar + i).map(bar => {
                      const inPart = !!shownLoop && bar >= shownLoop.startBar && bar <= shownLoop.endBar;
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
                          className="flex h-5 flex-1 cursor-pointer touch-none items-center pointer-coarse:h-6"
                        >
                          {/* A thin mark in a taller target */}
                          <span
                            className={cn(
                              'h-1.5 w-full rounded-none transition-colors',
                              inPart ? 'bg-primary' : doneHere > 0 ? 'bg-primary/40' : 'bg-foreground/15',
                              bar === (runBar ?? currentFormBar) && 'h-3'
                            )}
                          />
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </div>
            {!timing && (
              <div className={halves}>
                <Button
                  variant="outline"
                  disabled={!ready}
                  onClick={() => setManualLoop(l => ({ ...l, a: playerRef.current?.getCurrentTime() ?? null }))}
                >
                  Loop start{manualLoop.a !== null ? ` ${manualLoop.a.toFixed(1)}s` : ''}
                </Button>
                <Button
                  variant="outline"
                  disabled={!ready || manualLoop.a === null}
                  onClick={() => setManualLoop(l => ({ ...l, b: playerRef.current?.getCurrentTime() ?? null }))}
                >
                  Loop end{manualLoop.b !== null ? ` ${manualLoop.b.toFixed(1)}s` : ''}
                </Button>
                {(manualLoop.a !== null || manualLoop.b !== null) && (
                  <Button variant="outline" onClick={() => setManualLoop({ a: null, b: null })}>
                    <X aria-hidden />
                    Clear loop
                  </Button>
                )}
              </div>
            )}
        {!syncedTiming && formBars > 0 && (
          // No bar timings in the data: you set bar 1 and the tempo, the app spaces the bars evenly
          <div className="flex flex-col gap-2 rounded-inset bg-muted/60 p-3">
            <small className="text-muted-foreground">
              {approximate
                ? 'Approximate timing: nudge the start or tempo if the highlight drifts.'
                : 'No bar timings yet: press "Bar 1 is here" where the head starts, then tap the tempo.'}
            </small>
            <div className={halves}>
              <Button
                variant="outline"
                disabled={!ready}
                onClick={() => saveApprox({ ...approx, start: playerRef.current?.getCurrentTime() ?? 0 })}
              >
                Bar 1 is here
              </Button>
              <Button variant="outline" onClick={e => tapTempo(e.timeStamp)}>
                Tap tempo
              </Button>
            </div>
            {approx.start !== null && (
              <div className="flex items-center gap-2 text-sm">
                <span className="mr-auto">Bar 1 at</span>
                <Stepper
                  less="Start earlier"
                  more="Start later"
                  onLess={() => saveApprox({ ...approx, start: approx.start! - 0.1 })}
                  onMore={() => saveApprox({ ...approx, start: approx.start! + 0.1 })}
                >
                  <span className="min-w-20 text-center">{approx.start.toFixed(1)} s</span>
                </Stepper>
              </div>
            )}
            <div className="flex items-center gap-2 text-sm">
              <span className="mr-auto">Tempo</span>
              <Stepper
                less="Slower"
                more="Faster"
                onLess={() => saveApprox({ ...approx, bpm: approx.bpm - 1 })}
                onMore={() => saveApprox({ ...approx, bpm: approx.bpm + 1 })}
              >
                <span className="min-w-20 text-center tabular-nums">{approx.bpm} BPM</span>
              </Stepper>
            </div>
          </div>
        )}
              </div>
              {((timing && loop) || part) && (
                <div className="flex flex-col gap-2">
                  <small className="text-muted-foreground">Ways to practice</small>
                  <div className={halves}>
            {timing && loop && (
              <Button
                variant="outline"
                aria-pressed={callResponse}
                onClick={() => {
                  setCallResponse(c => !c);
                  resetCallResponse();
                }}
              >
                <Repeat aria-hidden />
                Call &amp; response
              </Button>
            )}
            {part &&
              (tempo ? (
                <>
                  <Button variant="outline" onClick={markClean}>
                    <Check aria-hidden />
                    Clean
                  </Button>
                  <div className="col-span-1! flex min-w-0 items-center justify-between gap-1">
                  <small className={cn(tempo.rung === LADDER.length - 1 && tempo.clean >= CLEAN_TO_STEP && 'text-success')}>
                    {tempoText}
                  </small>
                  <Button size="icon" variant="ghost" className="px-0!" aria-label="Reset the clean count" title="Reset the clean count" onClick={() => saveLadder(null)}>
                    <RotateCcw aria-hidden />
                  </Button>
                  </div>
                </>
              ) : (
                <Button variant="outline" onClick={() => saveLadder({ rung: 0, clean: 0 })}>
                  Build up from 0.5×
                </Button>
              ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
        </div>

        {/* 3. What you read while playing: the sheet music, or the chart */}
        {sheet ? (
          // On a phone it comes first, right under the tab you tapped
          <section aria-label="Sheet music" className="order-first flex min-w-0 flex-col @2xl:order-none @2xl:[grid-area:chart]">
            {sheetShown}
          </section>
        ) : !hasChart ? (
          !formBars && (
          <p className="text-sm text-muted-foreground @2xl:[grid-area:chart]">
            No chord changes yet. Set a loop in More options while it plays.
          </p>
          )
        ) : (
          <section aria-label="Chart" className="@container flex min-w-0 flex-col gap-2 @2xl:[grid-area:chart]">
            {rungId === 'keys' && (
              <div className="grid gap-2 @lg:grid-cols-2">
                {otherKeys.map((k, i) => (
                  <div key={k.name} className="flex flex-col gap-1.5 rounded-inset bg-muted/60 p-3">
                    <small className="font-medium text-foreground">{k.name}</small>
                    <p className="text-sm">
                      <span className="text-muted-foreground">Roots </span>
                      {k.tools.map(t => t.root).join(' ')}
                    </p>
                    <p className="text-sm">
                      <span className="text-muted-foreground">Guide tones </span>
                      <span className="text-primary">{k.tools.map(t => t.guide).join(' ')}</span>
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {runButton(`${k.name} roots`, 'Play roots', () => playScored(`${k.name} roots`, 'roots', k.bars, 1), i === 0 && !scored.running)}
                      {runButton(`${k.name} guides`, 'Play guide tones', () => playScored(`${k.name} guides`, 'guides', k.bars, 1))}
                    </div>
                    {runName.startsWith(`${k.name} `) && runLine}
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <h3>
                {chartShown ? chartName : 'Chart hidden'}
                <small className="ml-3 font-normal tracking-normal text-muted-foreground">
                  {formBars} bars{tune.concertKey ? ` · ${writtenKey(tune.concertKey)}` : ''}
                  {tune.feel ? ` · ${readableLabel(tune.feel)}` : ''}
                </small>
              </h3>
              {(!chartShown || peek) && (
                <Button size="sm" variant="ghost" onClick={() => setPeek(!peek)}>
                  {peek ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  {peek ? 'Hide' : 'Peek'}
                </Button>
              )}
            </div>
            {/* 4 bars a row (2 when narrow) and chords about 30 px, readable from a music stand */}
            {chartShown && (
              <ol className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
            {chartBars.map((b, bi) => {
              const inFocus = focus && b.formBar >= focus.startBar && b.formBar <= focus.endBar;
              const symbols = b.chords.map(c => writtenChord(c)?.symbol ?? c);
              const tools = chartTools[bi] ?? [];
              const detail =
                chartMode === 'roots'
                  ? tools.map(t => t?.root).filter(Boolean).join(' ')
                  : chartMode === 'guides'
                    ? tools.map(t => t?.guide).filter(Boolean).join(' → ')
                    : chartMode === 'arpeggios'
                      ? tools.map(t => t?.tones.join(' ')).filter(Boolean).join(' | ')
                      : '';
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
                      'flex h-full w-full flex-col items-start gap-0.5 rounded-inset border px-2.5 py-2 text-left transition-colors',
                      'min-h-24',
                      b.formBar === (runBar ?? currentFormBar) ? 'border-primary bg-primary/10' : 'border-border',
                      inFocus && 'ring-2 ring-ring',
                      !focus && stage && (b.formBar < stage.bars.startBar || b.formBar > stage.bars.endBar) && 'opacity-50',
                      timing && 'hover:bg-muted'
                    )}
                  >
                    <small className="text-muted-foreground">{b.formBar}</small>
                    <span
                      className={cn(
                        'font-medium',
                        'text-xl leading-tight @xs:text-3xl',
                        b.continued ? 'text-muted-foreground' : 'text-foreground'
                      )}
                    >
                      {symbols.join('  ') || '—'}
                    </span>
                    {detail && <small className={"text-base font-medium text-primary"}>{detail}</small>}
                  </button>
                </li>
              );
            })}
              </ol>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
