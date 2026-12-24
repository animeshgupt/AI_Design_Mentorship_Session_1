'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Disc3, Gauge, ImagePlus, ArrowLeft, CornerDownRight, Image as ImageIcon, Music, Video, TimerOff } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import DrillHead from '@/components/DrillHead';
import AssignmentCoach from '@/components/AssignmentCoach';
import Metronome, { DEFAULT_BPM } from '@/components/Metronome';
import PracticeModule from '@/components/PracticeModule';
import ChatOverlay, { CoachToggle } from '@/components/ChatOverlay';
import Drone from '@/components/Drone';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { applyPlanChange } from '@/lib/planChange';
import { cardText } from '@/lib/chatContext';
import { usePracticeData } from '@/components/PracticeData';
import { AREA, ITEM_GRID, TABS_ROW, WIDE_GRID } from '@/components/itemLayout';
import NotesToPlay from '@/components/NotesToPlay';
import SheetPage from '@/components/SheetPage';
import { shownTitle, type NotationLine } from '@/lib/notation';
import { hasTuner } from '@/lib/tuner';
import TunePlayer from '@/components/TunePlayer';
import Tuner from '@/components/Tuner';
import TuneListen from '@/components/TuneListen';
import PatternCoach from '@/components/PatternCoach';
import { canAttachSheet, itemCoach, itemNotation, listenTuneId as listenTuneIdOf, playerTuneId } from '@/lib/materials';
import { uploadSheetMusic } from '@/lib/sheetUpload';
import { clearSession, loadSession, saveSession } from '@/lib/sessionProgress';
import { keyLabel, type AssignmentCard } from '@/lib/assignments';
import type { KeyTimes } from '@/lib/keysPlayed';
import { PART_LABEL, partColor, partOf, type SessionPart } from '@/lib/sessionParts';
import { getConcept } from '@/lib/library';
import { isMinor, START_BPM, tuneKeyOf, withoutKeys, type PatternCoachPlan } from '@/lib/patternCoach';

// Under this many seconds on an item, Done asks first: it's usually a timer that never started
const SHORT_SECONDS = 30;
// A video as wide as the card allows without its height pushing the page into a scroll
const VIDEO_FIT = 'mx-auto w-full max-w-[max(18rem,calc((100dvh-var(--practice-bar-h,7rem)-17rem)*16/9))]';
// Moves focus to something that just replaced the button you pressed (kept outside: runs once per mount)
const focusOnShow = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
  key?: string; // concert key the brief picked for today — used when the topic names none
  tuneKey?: string; // concert key a tune's practice item starts in (the pattern coach's first key)
  lastPlayed?: Record<string, string>; // when each key of a pattern item was last practiced
  part?: SessionPart; // which of the four parts, when the brief sets it
  coach?: PatternCoachPlan; // pattern coach: which item's progress, and today's keys
  tuneStep?: { rung: string; part: { startBar: number; endBar: number } | null }; // the adaptive coach's step for a tune
  drone?: string; // fun ending: a concert key to drone in while you improvise
  assignment?: AssignmentCard; // teacher's work: its notes in today's key
  notes?: NotationLine[]; // a quiz weak spot: the notes to play, written pitch
};

function formatTimer(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function toEmbedUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const id = u.hostname.includes('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
    return id ? `https://www.youtube.com/embed/${id}` : null;
  } catch {
    return null;
  }
}

function briefAsPlanText(items: BriefItem[]): string {
  return items
    .map(
      (item, i) =>
        `${i + 1}. ${shownTitle(item.topic)} (${item.minutes} min) — ${item.why}${item.variation ? `\n   Try: ${item.variation}` : ''}`
    )
    .join('\n');
}

export default function SessionPlayer({
  items,
  log,
  weakestTopic,
  youtube,
  onComplete,
  onExit,
}: {
  items: BriefItem[];
  log: PracticeLogEntry[];
  weakestTopic?: string;
  youtube?: { url: string; title: string } | null;
  onComplete: (actualMinutes: Record<string, number>, changedTempos: Record<string, number>, keyTimes: Record<string, KeyTimes>) => void;
  onExit: () => void;
}) {
  const { log: library } = usePracticeData(); // includes items added since the plan was made
  // A session saved earlier today (refresh, swipe back, crash) picks up where it left off, paused
  const [saved] = useState(() => loadSession<BriefItem>());
  const resumed = saved?.stage === 'playing' && saved.items.length > 0 ? saved : null;
  const [sessionItems, setSessionItems] = useState<BriefItem[]>(resumed?.items ?? items);
  const [currentIndex, setCurrentIndex] = useState(() =>
    resumed ? Math.min(resumed.currentIndex, resumed.items.length - 1) : 0
  );
  // Time is kept per item, so Previous and back again resumes the clock instead of resetting it.
  // The running stretch is measured from a timestamp (not counted ticks), so it stays right even
  // when the browser slows timers in a background tab.
  const [elapsedByItem, setElapsedByItem] = useState<Record<string, number>>(resumed?.elapsedByItem ?? {});
  const [runStartedAt, setRunStartedAt] = useState<number | null>(() => (resumed ? null : Date.now())); // a fresh start runs at once
  const [, setTick] = useState(0);
  const running = runStartedAt !== null;
  const [sheetUrls, setSheetUrls] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.filter(i => i.sheetMusicUrl).map(i => [i.notionId, i.sheetMusicUrl!]))
  );
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const logButton = useRef<HTMLButtonElement>(null);
  const resumeAfterExit = useRef(false); // was the clock running when Exit was tapped?
  // Done pressed with under SHORT_SECONDS on the clock: ask before logging (usually a missed timer tap)
  const [shortDone, setShortDone] = useState(false);
  const actuals = useRef<Record<string, number>>(resumed?.actuals ?? {});
  // Seconds on each key of the cards that have keys: the log saves the ones you practiced
  const keyTimes = useRef<Record<string, KeyTimes>>(resumed?.keyTimes ?? {});
  // Tempos changed mid-session, by Notion ID — saved back to Notion on submit so next session starts there
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>(resumed?.changedTempos ?? {});
  // The tempo of the drill on screen (pattern coach, teacher's work): the metronome clicks the same one
  const [drillBpm, setDrillBpm] = useState(START_BPM);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Which reference tab is open — the metronome steps back while you play along with a recording
  const [openTab, setOpenTab] = useState<string | null>(null);

  const current = sessionItems[currentIndex];
  // A card that holds several keys (teacher's work, your own breakdown): which one you're on
  const [keyIndex, setKeyIndex] = useState(0);
  const cardKeys = current.assignment?.keys ?? [];
  const playKey = cardKeys[Math.min(keyIndex, cardKeys.length - 1)] ?? current.key;

  // The key on screen, timed while the clock runs. The pattern coach picks its own and says which;
  // `id` keeps the last card's key from counting on the next card.
  const [coachKey, setCoachKey] = useState<{ id: string; key: string } | null>(null);
  const timedKey = cardKeys.length > 1 ? playKey : coachKey?.id === current.notionId ? coachKey.key : undefined;
  const keyRun = useRef<{ id: string; key: string; since: number } | null>(null);
  /** Add the running stretch to the key it was spent on. */
  function bankKeyTime() {
    const run = keyRun.current;
    if (!run) return;
    const now = Date.now();
    const times = keyTimes.current[run.id];
    if (times) times.seconds[run.key] = (times.seconds[run.key] ?? 0) + (now - run.since) / 1000;
    run.since = now;
  }
  useEffect(() => {
    if (!running || !timedKey) return;
    const id = current.notionId;
    if (cardKeys.length > 1) keyTimes.current[id] ??= { keys: cardKeys.map(k => ({ key: k, name: keyLabel(k) })), seconds: {} };
    keyRun.current = { id, key: timedKey, since: Date.now() };
    return () => {
      bankKeyTime();
      keyRun.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a card's keys don't change while it's open
  }, [running, timedKey, current.notionId]);

  function secondsOn(id: string): number {
    const base = elapsedByItem[id] ?? 0;
    return id === current.notionId && runStartedAt !== null ? base + (Date.now() - runStartedAt) / 1000 : base;
  }
  const elapsedSeconds = Math.floor(secondsOn(current.notionId));

  /** Stop the clock, folding the running stretch into the current item's total. */
  function pauseClock() {
    if (runStartedAt === null) return;
    setElapsedByItem(prev => ({ ...prev, [current.notionId]: secondsOn(current.notionId) }));
    setRunStartedAt(null);
  }

  function toggleClock() {
    if (running) pauseClock();
    else setRunStartedAt(Date.now());
  }

  /** Move to another item: bank this item's time, then start that item's clock. */
  function moveTo(index: number) {
    pauseClock();
    setShortDone(false);
    setOpenTab(null);
    setKeyIndex(0);
    setDrillBpm(START_BPM);
    setCurrentIndex(index);
    setRunStartedAt(Date.now());
  }
  const currentEntry = log.find(e => e.id === current.notionId);
  // Items added from the chat don't carry their sheet, so look on the practice item too
  const itemSheetUrl = sheetUrls[current.notionId] || currentEntry?.sheetMusicUrl;
  // Only a teacher's item or a song you added takes sheet music; one that's already there always shows
  const canAddSheet = canAttachSheet(library?.find(e => e.id === current.notionId) ?? currentEntry);
  // A tune item (added from Tunes, or the starter's suggested tune) gets the tune tools
  // A tune item, a starter tune, or another goal's recap card opens the tune player
  const currentTuneId = playerTuneId(current, currentEntry);
  // A page you attached to a tune shows whichever card opens that tune
  const currentSheetUrl = itemSheetUrl || (currentTuneId && (library ?? log).find(e => e.tune === currentTuneId && e.sheetMusicUrl)?.sheetMusicUrl) || undefined;
  // A tune's first look only asks you to listen: a recording, not the whole ladder
  const listenTuneId = listenTuneIdOf(current);

  // What there is to read comes from lib/materials.ts, shared with the plan's pre-session check
  const notationData = useMemo(() => itemNotation(current, playKey), [current, playKey]);
  const coach = useMemo(() => itemCoach(current, currentEntry), [current, currentEntry]);

  const embedUrl = useMemo(() => {
    if (!youtube || current.topic !== weakestTopic) return null;
    return toEmbedUrl(youtube.url);
  }, [current.topic, weakestTopic, youtube]);

  async function handleSheetMusicSelect(file: File) {
    setUploading(true);
    setUploadError('');
    try {
      const url = await uploadSheetMusic(current.notionId, file);
      setSheetUrls(prev => ({ ...prev, [current.notionId]: url }));
    } catch (e: any) {
      setUploadError(e.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  // Redraw the clock while it runs (the time itself comes from the timestamp)
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setTick(t => t + 1), 500);
    return () => clearInterval(id);
  }, [running]);

  // Keep the screen awake for the whole session: a phone or tablet on the stand would otherwise
  // dim and lock mid-tune. The browser drops the lock when the tab is hidden, so take it again
  // when you come back.
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then(l => {
          if (cancelled) l.release().catch(() => {});
          else lock = l;
        })
        .catch(() => {}); // refused (low battery, unsupported): the session still works
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release().catch(() => {});
    };
  }, []);

  // Save progress as you go, so a refresh or crash resumes here (see sessionProgress.ts)
  const elapsedForSave = Math.floor(secondsOn(current.notionId) / 5); // re-save every 5 s while running
  useEffect(() => {
    bankKeyTime();
    saveSession<BriefItem>({
      items: sessionItems,
      currentIndex,
      elapsedByItem: { ...elapsedByItem, [current.notionId]: secondsOn(current.notionId) },
      actuals: actuals.current,
      changedTempos,
      keyTimes: keyTimes.current,
      stage: 'playing',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionItems, currentIndex, elapsedByItem, changedTempos, elapsedForSave]);

  function goBack() {
    if (currentIndex === 0) return;
    moveTo(currentIndex - 1);
  }

  function finish(nextActuals: Record<string, number>) {
    if (Object.keys(nextActuals).length === 0) {
      // Everything was skipped: nothing to rate or log
      clearSession();
      onExit();
      return;
    }
    bankKeyTime();
    saveSession<BriefItem>({
      items: sessionItems,
      currentIndex,
      elapsedByItem,
      actuals: nextActuals,
      changedTempos,
      keyTimes: keyTimes.current,
      stage: 'review',
    });
    onComplete(nextActuals, changedTempos, keyTimes.current);
  }

  /** Done: log this item's time and move on. Skipping moves on without logging it. */
  function markDone({ skip = false } = {}) {
    if (!skip && elapsedSeconds < SHORT_SECONDS) {
      pauseClock();
      setShortDone(true);
      return;
    }
    if (skip) delete actuals.current[current.notionId];
    else actuals.current[current.notionId] = Math.max(1, Math.round(elapsedSeconds / 60));

    if (currentIndex + 1 < sessionItems.length) {
      moveTo(currentIndex + 1);
    } else {
      pauseClock();
      setShortDone(false);
      finish(actuals.current);
    }
  }

  // Mid-session plan edits from the coach chat apply here, not back on the main screen —
  // editing the item you're currently on resets the timer since it's now a different task.
  // Returns why when the change can't be made.
  function applyProposal(proposal: PlanProposal): string | null {
    const result = applyPlanChange(sessionItems, library ?? log, proposal);
    if ('error' in result) return result.error;
    const at = result.items.findIndex(i => i.notionId === current.notionId);
    setSessionItems(result.items);
    setCurrentIndex(at !== -1 ? at : Math.min(currentIndex, result.items.length - 1));
    if (at === -1) {
      // A different task now: its own clock, started fresh
      setKeyIndex(0);
      setRunStartedAt(Date.now());
      setShortDone(false);
    }
    return null;
  }

  // Guardrail for silent partial-logging: exiting mid-session used to discard completed items
  // with no write-back and no confirmation. Exit always asks instead.
  // The item you're on counts too once it has real time on it.
  const currentCounts = !(current.notionId in actuals.current) && elapsedSeconds >= SHORT_SECONDS;
  const doneSoFar = Object.keys(actuals.current).length + (currentCounts ? 1 : 0);

  function requestExit() {
    // The pop-up covers the timer, so the clock waits for the answer
    resumeAfterExit.current = running;
    pauseClock();
    setShowExitConfirm(true);
  }

  function keepPracticing() {
    setShowExitConfirm(false);
    if (resumeAfterExit.current) setRunStartedAt(Date.now());
  }

  function logSoFar() {
    pauseClock();
    const next = { ...actuals.current };
    if (currentCounts) next[current.notionId] = Math.max(1, Math.round(elapsedSeconds / 60));
    finish(next);
  }

  function discard() {
    clearSession();
    onExit();
  }

  // The practice bar's real height (it wraps to more rows on narrow phones) → a CSS variable used
  // for the page's bottom padding.
  const [minutes, seconds] = formatTimer(elapsedSeconds).split(':');
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(([entry]) => {
      root.style.setProperty('--practice-bar-h', `${Math.ceil(entry.borderBoxSize[0].blockSize)}px`);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--practice-bar-h');
    };
  }, []);

  const targetSeconds = current.minutes * 60;
  const progress = Math.min(elapsedSeconds / targetSeconds, 1) * 100;
  const overtime = elapsedSeconds > targetSeconds;

  // Reference material for this item, shown as tabs (only the ones that exist). Notation opens
  // first when there is one; only the open tab is mounted, so the video loads only when asked for.
  const refTabs = [
    listenTuneId && { value: 'listen', label: 'Listen', icon: <Video aria-hidden /> },
    currentTuneId && { value: 'tune', label: 'Play along', icon: <Disc3 aria-hidden /> },
    coach && { value: 'pattern', label: 'Pattern coach', icon: <Gauge aria-hidden /> },
    // Not beside the pattern coach: it writes out the same item, with the sound and the scoring
    notationData && !coach && { value: 'notation', label: 'Notation', icon: <Music aria-hidden /> },
    embedUrl && { value: 'video', label: 'Video', icon: <Video aria-hidden /> },
    // A tune always has one: yours, or the one the app writes to match the recording
    (currentTuneId || currentSheetUrl || canAddSheet) && { value: 'sheet', label: 'Sheet music', icon: <ImageIcon aria-hidden /> },
  ].filter(Boolean) as { value: string; label: string; icon: React.ReactNode }[];
  const defaultTab = listenTuneId ? 'listen' : currentTuneId ? 'tune' : coach ? 'pattern' : notationData ? 'notation' : currentSheetUrl ? 'sheet' : embedUrl ? 'video' : 'sheet';
  const isLast = currentIndex === sessionItems.length - 1;
  const activeTab = refTabs.length === 0 ? null : refTabs.length === 1 ? refTabs[0].value : openTab ?? defaultTab;
  // On a tune the title sits left, beside the tabs, to leave the chart room: it's read from the stand.
  // That holds for every tab, so nothing moves when you switch.
  const onTune = !!currentTuneId;
  // The sheet music takes the chart's place inside the tune player, so the recording keeps playing
  const sheetInTune = onTune && activeTab === 'sheet';

  // Notes sit beside the words from an upright iPad; a page or a video needs more width
  const besideNotes = activeTab === 'pattern' || activeTab === 'notation';
  const drilling = activeTab === 'pattern' || (activeTab === 'notation' && !!current.assignment);
  // The warm-up and other cards with nothing to read or watch are just their words
  const hasMaterial = refTabs.length > 0;

  // One card, many keys. They change the notes, so they sit right above them
  const keyPicker = cardKeys.length > 1 && (
    <div className={cn('flex flex-wrap gap-1', !hasMaterial && 'justify-center')} role="group" aria-label="Today's keys">
      {cardKeys.map((k, i) => (
        <Button key={k} size="sm" variant="outline" aria-pressed={i === keyIndex} onClick={() => setKeyIndex(i)}>
          {keyLabel(k)}
        </Button>
      ))}
    </div>
  );

  const replaceSheet = canAddSheet && (
    <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
      <ImagePlus />
      {uploading ? 'Uploading…' : 'Replace image'}
    </Button>
  );
  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept="image/*"
      className="hidden"
      onChange={e => {
        const file = e.target.files?.[0];
        if (file) handleSheetMusicSelect(file);
        e.target.value = '';
      }}
    />
  );
  const uploadFailed = uploadError && (
    <p className="text-xs text-destructive" role="alert">
      {uploadError}
    </p>
  );
  // Beside the sheet the app writes: your own page takes its place
  const addSheet = canAddSheet && (
    <>
      {fileInput}
      <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
        <ImagePlus aria-hidden />
        {uploading ? 'Uploading…' : 'Use my own'}
      </Button>
      {uploadFailed}
    </>
  );
  const sheetPanel = (
    <>
      <div className={onTune ? 'flex flex-col items-center gap-3' : AREA.wideMusic}>
        {!onTune && keyPicker}
        {!onTune && currentSheetUrl && replaceSheet && <div className="-my-1 self-end">{replaceSheet}</div>}
        {fileInput}
        {onTune && (
          <div className="flex min-h-9 w-full items-center justify-between gap-3">
            <h3>Sheet music</h3>
            {currentSheetUrl && replaceSheet}
          </div>
        )}
        {currentSheetUrl ? (
          <>
            <Dialog>
              <DialogTrigger
                aria-label="Enlarge the sheet music"
                className="block w-full cursor-zoom-in overflow-hidden rounded-inset border border-border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {onTune ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={currentSheetUrl} alt={`Sheet music excerpt for ${shownTitle(current.topic)}`} className="w-full" />
                ) : (
                  <SheetPage key={currentSheetUrl} src={currentSheetUrl} alt={`Sheet music excerpt for ${shownTitle(current.topic)}`} />
                )}
              </DialogTrigger>
              {/* As wide as the screen, to read from the stand; a tall page scrolls */}
              <DialogContent className="max-h-dvh sm:max-h-[calc(100dvh-2rem)] sm:max-w-none">
                <DialogTitle>{shownTitle(current.topic)}</DialogTitle>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={currentSheetUrl} alt={`Sheet music for ${shownTitle(current.topic)}, enlarged`} className="w-full rounded-inset bg-background" />
              </DialogContent>
            </Dialog>
          </>
        ) : !canAddSheet ? (
          <p className="w-full text-sm text-muted-foreground">No sheet music for this one.</p>
        ) : (
          // Empty state: the one action says what goes here
          <div className={cn('flex w-full flex-col items-center justify-center gap-3 rounded-inset border border-dashed border-border px-4 py-8 text-center', onTune && 'min-h-52')}>
            <ImagePlus className="size-6 text-muted-foreground" aria-hidden />
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              {uploading ? 'Uploading…' : 'Add sheet music'}
            </Button>
          </div>
        )}
        {uploadFailed}
      </div>
    </>
  );

  const refPanels: Record<string, React.ReactNode> = {
    listen: listenTuneId && (
      <div className={cn(AREA.wideMusic, VIDEO_FIT)}>
        <TuneListen key={current.notionId} tuneId={listenTuneId} />
      </div>
    ),
    tune: currentTuneId && (
      <TunePlayer
        key={current.notionId}
        tuneId={currentTuneId}
        itemId={current.notionId}
        startStep={current.tuneStep}
        sheet={sheetInTune ? sheetPanel : undefined}
        ownSheet={!!currentSheetUrl}
        addSheet={addSheet}
      />
    ),
    pattern: coach && (
      <PatternCoach
        key={current.notionId}
        topic={current.topic}
        why={withoutKeys(current.why)}
        play={current.variation && withoutKeys(current.variation)}
        itemId={coach.itemId}
        conceptId={coach.conceptId}
        patternId={coach.pattern}
        fixedKeys={coach.fixed ? { recap: coach.recap, newKeys: coach.newKeys, of: coach.of } : undefined}
        bpm={drillBpm}
        setBpm={setDrillBpm}
        tuneKey={current.tuneKey ?? (currentEntry && tuneKeyOf(currentEntry, isMinor(getConcept(coach.conceptId))))}
        lastPlayed={current.lastPlayed}
        onKey={(key, keys) => {
          const id = current.notionId;
          keyTimes.current[id] = { keys, seconds: keyTimes.current[id]?.seconds ?? {} };
          setCoachKey({ id, key });
        }}
        startBpm={changedTempos[current.notionId] ?? current.coach?.bpm ?? currentEntry?.tempoBpm}
      />
    ),
    notation: notationData &&
      (current.assignment && playKey ? (
        <AssignmentCoach key={current.notionId} keys={keyPicker} card={current.assignment} concertKey={playKey} notation={notationData} bpm={drillBpm} setBpm={setDrillBpm} />
      ) : (
        <NotesToPlay key={current.notionId} keys={keyPicker} notation={notationData} bpm={changedTempos[current.notionId] ?? currentEntry?.tempoBpm ?? DEFAULT_BPM} />
      )),
    video: embedUrl && (
      <div className={cn(AREA.wideMusic, VIDEO_FIT)}>
        {keyPicker}
        {/* Guardrail (CLAUDE.md): the video is a candidate, not a confirmed match */}
        <p className="self-center text-center text-xs text-muted-foreground">
          Suggested: check it matches <span className="font-medium">{shownTitle(current.topic)}</span>
        </p>
        <div className="aspect-video w-full overflow-hidden rounded-inset border border-border">
          <iframe
            src={embedUrl}
            title={youtube!.title}
            loading="lazy"
            className="h-full w-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    ),
    sheet: sheetPanel,
  };

  const howTo = !!current.assignment?.howTo.length && (
    <ol className="mt-1 flex max-w-xl list-decimal flex-col gap-1 pl-5 text-left text-base text-foreground/80">
      {current.assignment.howTo.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  );

  // What to practice and why. On a drill the why is behind the info button; the pattern coach writes its
  // own, since its title follows the key you're on
  const header = activeTab === 'pattern' ? null : drilling ? (
    <>
      <DrillHead title={shownTitle(current.topic)} info={<p className="text-base">{current.why}</p>} />
      {howTo && <div className={AREA.text}>{howTo}</div>}
    </>
  ) : (
    <div className={cn('flex flex-col', onTune ? 'gap-0.5 short:md:flex-row short:md:items-baseline short:md:gap-3' : hasMaterial ? 'contents' : 'mx-auto max-w-2xl items-center gap-2 py-4 text-center')}>
      <h2 className={cn('text-2xl text-balance text-foreground', onTune ? 'sm:text-4xl short:md:text-2xl' : hasMaterial ? AREA.head : 'sm:text-4xl')}>
        {/* A II–V–I stays in one piece when the title wraps */}
        {shownTitle(current.topic).replace(/(?<=II)[–-]V[–-](?=I)/, m => `\u2060${m[0]}\u2060V\u2060${m[2]}\u2060`)}
      </h2>
      <div className={cn('flex flex-col gap-2', !onTune && (hasMaterial ? AREA.text : 'items-center'))}>
        <p className="max-w-xl text-base text-pretty text-foreground/80">{coach ? withoutKeys(current.why) : current.why}</p>
        {howTo}
        {current.drone && (
          <div className="mt-2">
            <Drone key={current.notionId} concertKey={current.drone} />
          </div>
        )}
        {current.isTechnique && current.variation && (
          <p className="flex max-w-xl gap-1.5 text-left text-base text-foreground">
            <CornerDownRight className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
            {coach ? withoutKeys(current.variation) : current.variation}
          </p>
        )}
      </div>
    </div>
  );

  const tabsList = (className: string) => (
    <TabsList aria-label="Reference material" className={className}>
      {refTabs.map(t => (
        <TabsTrigger key={t.value} value={t.value}>
          {t.icon}
          {t.label}
        </TabsTrigger>
      ))}
    </TabsList>
  );

  return (
    // Bottom padding clears the fixed practice bar so no content is ever hidden behind it
    <div className="flex flex-col gap-4 short:md:gap-2 lg:-mt-4 lg:-mb-6 pb-[var(--practice-bar-h,13rem)]">
      {/* Stays in reach when a long item scrolls */}
      <div className="sticky top-0 z-10 -mx-1 -my-1 flex items-center gap-1 bg-background px-1">
        <Badge variant="outline" className="mr-auto">
          Item {currentIndex + 1} of {sessionItems.length}
        </Badge>
        <CoachToggle session />
        <Button variant="ghost" onClick={requestExit}>
          Exit session
        </Button>
      </div>

      {/* Closing it any way (Escape, a tap outside, the X) keeps practicing: nothing is lost by accident */}
      <Dialog open={showExitConfirm} onOpenChange={open => !open && keepPracticing()}>
        {/* Focus starts on Log, so a second Enter can't discard the session */}
        <DialogContent initialFocus={doneSoFar > 0 ? logButton : true}>
          <DialogHeader>
            <DialogTitle>Exit this session?</DialogTitle>
            <DialogDescription>
              {doneSoFar === 0
                ? `Nothing to log yet: no item has ${SHORT_SECONDS} seconds of practice.`
                : `You've practiced ${doneSoFar} of ${sessionItems.length} items${currentCounts ? ", counting the one you're on" : ''}. If you discard the session, nothing is logged.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="destructive" onClick={discard}>
              Discard session
            </Button>
            <Button ref={logButton} onClick={logSoFar} disabled={doneSoFar === 0}>
              Log session
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Today's session as a thin strip under it: one segment per item, sized by its minutes.
          Replaces the old left rail, so the music gets the full width. */}
      <nav aria-label="Today's session">
        <ol className="flex w-full gap-1.5">
          {sessionItems.map((item, i) => {
            const isDone = i < currentIndex;
            const isCurrent = i === currentIndex;
            return (
              <li
                key={item.notionId}
                style={{ flexGrow: item.minutes, flexBasis: 0 }}
                className="flex min-w-0 flex-col gap-1"
                aria-current={isCurrent ? 'step' : undefined}
              >
                <span
                  className={cn('h-1.5 rounded-full', isCurrent ? 'ring-2 ring-ring' : !isDone && 'opacity-30')}
                  style={{ background: partColor(partOf(item)) }}
                  title={PART_LABEL[partOf(item)]}
                />
                <span
                  className={cn(
                    'flex items-center gap-1 truncate text-xs',
                    isCurrent ? 'font-medium text-foreground' : 'hidden text-muted-foreground sm:flex',
                    isDone && 'line-through'
                  )}
                  title={`${shownTitle(item.topic)} · ${item.minutes} min`}
                >
                  {isDone && <Check className="size-3 shrink-0" aria-label="done" />}
                  <span className="truncate">{shownTitle(item.topic)}</span>
                </span>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="min-w-0">
        <div className={cn('@container rounded-surface border border-border bg-card px-4 py-5 sm:px-6', onTune && 'flex flex-col gap-5 sm:px-8 short:md:gap-3 short:md:py-2')}>
          {onTune ? (
            <>
              {header}
              {/* The tune player takes the full width: its chart is read from the stand */}
              <Tabs
                key={current.notionId}
                value={activeTab ?? undefined}
                onValueChange={v => setOpenTab(String(v))}
                className="flex w-full flex-col items-start gap-4 short:md:gap-2">
                {refTabs.length > 1 && tabsList('md:-mt-18 md:self-end short:md:-mt-13')}
                {/* One panel for both tabs, so the player isn't restarted by switching */}
                <TabsContent key="tune" value={sheetInTune ? 'sheet' : 'tune'} className="w-full">
                  {refPanels.tune}
                </TabsContent>
                {refTabs
                  .filter(t => t.value !== 'tune' && t.value !== 'sheet')
                  .map(t => (
                    <TabsContent key={t.value} value={t.value} className="mx-auto w-full max-w-2xl">
                      {refPanels[t.value]}
                    </TabsContent>
                  ))}
              </Tabs>
            </>
          ) : hasMaterial ? (
            // What to do and its controls on the left, what you read on the right (itemLayout.ts).
            // Keyed per item so each opens on its own best tab.
            <Tabs
              key={current.notionId}
              value={activeTab ?? undefined}
              onValueChange={v => setOpenTab(String(v))}
              className={cn(besideNotes ? ITEM_GRID : WIDE_GRID, refTabs.length > 1 ? TABS_ROW.shown : TABS_ROW.none)}>
              {header}
              {refTabs.length > 1 && tabsList(besideNotes ? AREA.tabs : AREA.wideTabs)}
              {refTabs.map(t => (
                <TabsContent key={t.value} value={t.value} className="contents">
                  {refPanels[t.value]}
                </TabsContent>
              ))}
            </Tabs>
          ) : (
            <>
              {header}
              {keyPicker}
            </>
          )}
          {hasTuner(current) && !onTune && <Tuner key={current.notionId} />}
        </div>
      </div>

      {/* Practice bar — fixed to the bottom so the timer, metronome and Previous / Done are always in reach.
          Left: the two tools, each with its own play toggle. Right: navigation, on its own row when the
          bar itself is narrow (upright iPad, or the Coach panel open), not just the screen. */}
      <div
        ref={barRef}
        role="region"
        aria-label="Practice controls"
        className="@container fixed inset-x-0 bottom-0 z-30 transition-[right] duration-200 ease-out lg:right-(--coach-w) border-t border-border bg-material backdrop-blur-xl backdrop-saturate-150"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-3 px-4 pt-3 sm:gap-x-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:px-6">
          {shortDone ? (
            // Done with almost nothing on the clock: the question takes the bar's place until it's
            // answered. Keep practicing sits where Done was, so a double tap can't skip anything.
            <>
              <div
                ref={focusOnShow}
                tabIndex={-1}
                role="alert"
                className="flex w-full items-center gap-3 outline-none md:w-auto"
              >
                <TimerOff className="size-6 shrink-0 text-warning" aria-hidden />
                <p className="text-lg font-semibold">Only {formatTimer(elapsedSeconds)} on the clock</p>
              </div>
              <div className="flex w-full gap-2 md:ml-auto md:w-auto">
                <Button variant="outline" onClick={() => markDone({ skip: true })} size="lg" className="flex-1 md:flex-none">
                  Skip this item
                </Button>
                <Button
                  onClick={() => {
                    setShortDone(false);
                    setRunStartedAt(Date.now());
                  }}
                  size="lg" className="flex-1 md:flex-none"
                >
                  Keep practicing
                </Button>
              </div>
            </>
          ) : (
            <>
              <PracticeModule
                label="Timer"
                running={running}
                onToggle={toggleClock}
                startLabel="Start timer"
                stopLabel="Pause timer"
                track={
                  // Fills toward this item's target time
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-foreground/15"
                    role="progressbar"
                    aria-label="Time on this item"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress)}
                  >
                    <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${progress}%` }} />
                  </div>
                }
              >
                <div className="flex flex-col sm:min-w-52 sm:flex-row sm:items-baseline sm:gap-2">
                  {/* Paused is grey, so a stopped clock shows from the stand */}
                  <span
                    className={cn(
                      'text-2xl leading-none font-semibold tabular-nums transition-colors sm:text-4xl sm:leading-none',
                      !running ? 'text-muted-foreground' : overtime ? 'text-primary' : 'text-foreground'
                    )}
                  >
                    {/* Digits keep one width as they tick; the colon keeps its own narrow one */}
                    {minutes}
                    <span className="normal-nums">:</span>
                    {seconds}
                  </span>
                  <span className="text-xs whitespace-nowrap text-muted-foreground max-sm:leading-tight">
                    {overtime ? `+${formatTimer(elapsedSeconds - targetSeconds)} over` : `of ${current.minutes} min`}
                  </span>
                </div>
              </PracticeModule>

              <div className="h-12 w-px bg-border max-sm:hidden" aria-hidden />

              {/* Keyed per item so it resets to that item's Notion settings (or this session's changed tempo) */}
              <Metronome
                key={current.notionId}
                // Steps back (still usable) while a recording is the timekeeper
                className={cn(
                  'max-sm:min-[360px]:ml-auto',
                  (activeTab === 'tune' || sheetInTune) && 'opacity-50 transition-opacity focus-within:opacity-100 hover:opacity-100'
                )}
                initialBpm={changedTempos[current.notionId] ?? currentEntry?.tempoBpm}
                sharedBpm={drilling ? drillBpm : undefined}
                timeSignature={currentEntry?.timeSignature}
                subdivision={currentEntry?.subdivision}
                onBpmChange={bpm => {
                  if (drilling) setDrillBpm(bpm);
                  setChangedTempos(prev => ({ ...prev, [current.notionId]: bpm }));
                }}
              />

              {/* Navigation — Done is the one primary action. "Previous" (not "Back") so it can't be
                  mistaken for leaving the session. */}
              <div className="flex w-full gap-2 @min-[57rem]:ml-auto @min-[57rem]:w-auto">
                <Button
                  variant="outline"
                  onClick={goBack}
                  disabled={currentIndex === 0}
                  size="lg"
                >
                  <ArrowLeft />
                  {/* Just the arrow on a phone, where both words don't fit */}
                  <span className="max-sm:sr-only">Previous</span>
                </Button>
                <Button onClick={() => markDone()} size="lg" className="flex-1 @min-[57rem]:flex-none">
                  <Check />
                  {isLast ? 'Done — Finish' : 'Done — Next item'}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Music Coach — right-hand panel, closed at the start of a session so the music stays in view */}
      <ChatOverlay
        log={log}
        plan={briefAsPlanText(sessionItems)}
        planTopics={sessionItems.map(i => i.topic)}
        onScreen={cardText(current, { index: currentIndex, of: sessionItems.length, seconds: elapsedSeconds, concertKey: playKey })}
        onApplyProposal={applyProposal}
        inSession
      />
    </div>
  );
}
