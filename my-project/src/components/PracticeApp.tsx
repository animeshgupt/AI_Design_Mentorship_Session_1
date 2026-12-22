'use client';

import type { AssignmentCard } from '@/lib/assignments';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BookOpen, Disc3, GraduationCap, House, Library, ListChecks, Music, Play, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import ChatOverlay, { CoachToggle } from '@/components/ChatOverlay';
import FoundationsView from '@/components/FoundationsView';
import TunesView from '@/components/TunesView';
import { GoalsWidget } from '@/components/Goals';
import { PracticeItemsPage } from '@/components/PracticeItems';
import { PracticeDataProvider, usePracticeData } from '@/components/PracticeData';
import { GoalCheckNotice } from '@/components/GoalCheckNotice';
import type { StaleGoal } from '@/lib/goalCheck';
import { MissingMaterials } from '@/components/MaterialsCheck';
import { checkPlan, materialKey, tuneFacts, type MissingMaterial, type TuneFacts } from '@/lib/materials';
import type { Tune } from '@/lib/tunes';
import { isRoutineId, routineLogEntry } from '@/lib/routine';
import SessionBar, { type SessionBarState } from '@/components/SessionBar';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import SessionTimeline from '@/components/SessionTimeline';
import { groupByPart, PART_LABEL, partColor, type SessionPart } from '@/lib/sessionParts';
import { onGoalsChange } from '@/lib/planRules';
import PlanLoader from '@/components/PlanLoader';
import { CoachDecisions, WeeklyReviewToday, type CoachDecisionView } from '@/components/CoachNotes';
import { coachQuery, skipToday } from '@/lib/coachSetting';
import type { PatternCoachPlan } from '@/lib/patternCoach';
import SessionFeedback from '@/components/SessionFeedback';
import SessionPlayer from '@/components/SessionPlayer';
import TodayRecap from '@/components/TodayRecap';
import {
  LastSessionWidget,
  StreakWidget,
  WeekWidget,
  Widget,
  type HomeData,
} from '@/components/HomeWidgets';
import { DailyQuizTile, QUIZ_OPEN_EVENT, QuizPage } from '@/components/DailyQuiz';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { localDateKey, rememberTimeZone } from '@/lib/dates';
import { clearSession, loadSession } from '@/lib/sessionProgress';
import { personStorage, rememberPerson } from '@/lib/personStorage';
import { AccountButton } from '@/components/AccountButton';
import { setPlayer, type Player } from '@/lib/player';
import type { Person } from '@/lib/people';

type Mode = 'plan' | 'playing' | 'review';

type View = 'home' | 'quiz' | 'items' | 'foundations' | 'tunes';

type Tab = 'home' | 'quiz' | 'library';
type LibraryView = 'items' | 'foundations' | 'tunes';

// Top tabs: Today, Library (everything you browse, with its own tabs inside), then Quiz.
// No side menu: the page, the tune grid and the chart get the full width.
const TABS: { tab: Tab; label: string; icon: typeof House }[] = [
  { tab: 'home', label: 'Today', icon: House },
  { tab: 'library', label: 'Library', icon: Library },
  { tab: 'quiz', label: 'Quiz', icon: GraduationCap },
];
const LIBRARY_TABS: { view: LibraryView; label: string; icon: typeof House }[] = [
  { view: 'tunes', label: 'Tunes', icon: Disc3 },
  { view: 'foundations', label: 'Foundations', icon: BookOpen },
  { view: 'items', label: 'Practice items', icon: ListChecks },
];
const VIEWS: View[] = ['home', 'quiz', 'items', 'foundations', 'tunes']; // ?view=goals (old) falls back to home

// Goals live on Today (the Goals tile has Up next and Done too)
const tabOf = (v: View): Tab => (v === 'home' || v === 'quiz' ? v : 'library');

// Each screen lives in the URL (?view=tunes&tune=…), so Back, refresh and bookmarks keep your place
type Place = { view: View; tune?: string; concept?: string };

function readPlace(): Place {
  const q = new URLSearchParams(window.location.search);
  const v = q.get('view') as View | null;
  return {
    view: v && VIEWS.includes(v) ? v : 'home',
    tune: q.get('tune') ?? undefined,
    concept: q.get('concept') ?? undefined,
  };
}

function placeUrl(p: Place): string {
  const q = new URLSearchParams();
  if (p.view !== 'home') q.set('view', p.view);
  if (p.view === 'tunes' && p.tune) q.set('tune', p.tune);
  if (p.view === 'foundations' && p.concept) q.set('concept', p.concept);
  const qs = q.toString();
  return qs ? `?${qs}` : window.location.pathname;
}

type TodayItem = { topic: string; minutesPracticed: number; selfRating: number };

type BriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  sheetMusicUrl?: string;
  key?: string; // concert key for today's notation (technique items)
  routine?: boolean; // the app-scheduled warm-up — not a Notion item
  pattern?: string; // library pattern id for today (set in code, see progression.ts)
  part?: SessionPart; // which of the four parts, when the brief sets it
  coach?: PatternCoachPlan; // pattern coach: which item's progress, and today's keys
  tuneStep?: { rung: string; part: { startBar: number; endBar: number } | null }; // the adaptive coach's step for a tune
  assignment?: AssignmentCard; // teacher's work or your own breakdown (its keys when one card holds several)
};

type Brief = {
  items: BriefItem[];
  totalMinutes: number;
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  log: PracticeLogEntry[];
  repeatWarning?: boolean;
  goal?: { kind: 'tune' | 'skill'; title: string }; // the goal the session is built around
  focusLine?: { focus: string; slot: number; next: string | null; then: string | null } | null; // goals' turns
  edited?: boolean; // you changed it (minutes, order, removals, chat) — don't rebuild it silently
  coach?: { summary: string; decisions: CoachDecisionView[] } | null; // the adaptive coach's changes
  coachPaused?: string; // this month's coach is used up: a plain plan, and this says when it's back
  goalCheck?: StaleGoal[]; // goals left out: their tune, skill or practice item is gone
  tunes?: TuneFacts; // which tunes have a recording and chords, for the pre-session check
};

// Before the first API call, so the server plans for your day and not its own (UTC)
rememberTimeZone();

/** Today's date, once the browser is running: the server's HTML would show its own day (UTC). */
function TodayDate() {
  return useSyncExternalStore(
    () => () => {},
    () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
    () => '\u00a0'
  );
}

// Today's brief is saved per day in this browser, so refreshing or coming back later shows the
// same plan (and keeps minute edits) instead of calling Claude again. Regenerate replaces it.
function todayKey(): string {
  return localDateKey();
}
const BRIEF_CACHE_PREFIX = 'jazz-coach:brief:';

function loadCachedBrief(): Brief | null {
  try {
    const raw = personStorage.getItem(BRIEF_CACHE_PREFIX + todayKey());
    return raw ? (JSON.parse(raw) as Brief) : null;
  } catch {
    return null;
  }
}

function saveCachedBrief(brief: Brief | null) {
  try {
    // Drop any earlier days' plans so storage doesn't accumulate.
    for (const k of personStorage.keys()) {
      if (k.startsWith(BRIEF_CACHE_PREFIX) && k !== BRIEF_CACHE_PREFIX + todayKey()) personStorage.removeItem(k);
    }
    if (brief) personStorage.setItem(BRIEF_CACHE_PREFIX + todayKey(), JSON.stringify(brief));
    else personStorage.removeItem(BRIEF_CACHE_PREFIX + todayKey());
  } catch {
    // Storage unavailable (private mode etc.) — the plan just won't survive a refresh.
  }
}

// What you said an item can do without ("Not needed"), kept in this browser so it isn't asked again
const NOT_NEEDED_KEY = 'jazz-coach:not-needed';

function loadNotNeeded(): string[] {
  try {
    return JSON.parse(personStorage.getItem(NOT_NEEDED_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function briefAsPlanText(brief: Brief): string {
  return brief.items
    .map(
      (item, i) =>
        `${i + 1}. ${item.topic} (${item.minutes} min) — ${item.why}${item.variation ? `\n   Try: ${item.variation}` : ''}`
    )
    .join('\n');
}

export default function PracticeApp({ person }: { person: Person & Player }) {
  setPlayer(person); // before anything names a key: notes, sounds and the mic follow their horn
  // Before any child reads what this browser remembers. Not on the server, where people share the process
  useState(() => {
    if (typeof window !== 'undefined') rememberPerson(person);
  });
  return (
    <PracticeDataProvider>
      <PracticeAppInner person={person} />
    </PracticeDataProvider>
  );
}

function PracticeAppInner({ person }: { person: Person & Player }) {
  const { log: library, onGoalsChanged, refresh: refreshPractice } = usePracticeData();
  // Goals changed after today's plan was edited: offer to rebuild instead of discarding the edits
  const [goalsChanged, setGoalsChanged] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  // Only read once a plan is on screen, so the server's HTML never depends on it
  const [notNeeded, setNotNeeded] = useState<string[]>(() => (typeof window === 'undefined' ? [] : loadNotNeeded()));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('plan');
  const [actualMinutes, setActualMinutes] = useState<Record<string, number>>({});
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>({});
  const [todayItems, setTodayItems] = useState<TodayItem[] | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);
  const [view, setViewState] = useState<View>('home');
  const [selectedTune, setSelectedTune] = useState<string | undefined>(undefined);
  // The Library tab reopens on the last Library screen you used
  const [lastLibrary, setLastLibrary] = useState<LibraryView>('tunes');
  // A goal's play button asked for a plan built around it, but today's plan has your edits: confirm first
  const [pendingGoal, setPendingGoal] = useState<string | null>(null);
  // A session started earlier today and not yet logged (refresh, crash): offer to resume it
  const [savedSession, setSavedSession] = useState<{ at: number; of: number } | null>(null);
  // Phone: the session is a bar at the bottom; this is its sheet with the details
  const [sessionOpen, setSessionOpen] = useState(false);
  // The page's large title; when it scrolls under the top bar, the bar shows it small
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [condensed, setCondensed] = useState(false);
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setCondensed(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [view, mode]);
  // Cross-links between Library views: the concept or practice item a link asked to open
  const [foundationsConcept, setFoundationsConcept] = useState<string | undefined>(undefined);
  const [highlightItem, setHighlightItem] = useState<string | undefined>(undefined);

  function applyPlace(p: Place) {
    setViewState(p.view);
    if (p.view !== 'home' && p.view !== 'quiz') setLastLibrary(p.view);
    setSelectedTune(p.tune);
    if (p.concept) setFoundationsConcept(p.concept);
  }

  /** Go to a screen: a new browser history entry, so Back returns here. */
  function navigate(p: Place) {
    applyPlace(p);
    if (typeof window !== 'undefined') window.history.pushState(p, '', placeUrl(p));
    window.scrollTo({ top: 0 });
  }

  const setView = (v: View) => navigate({ view: v });

  // The Today tile opens the Quiz page
  useEffect(() => {
    const onOpen = () => {
      if (readPlace().view !== 'quiz') navigate({ view: 'quiz' });
    };
    window.addEventListener(QUIZ_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(QUIZ_OPEN_EVENT, onOpen);
    // navigate only sets state and history: nothing here goes stale
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open on the screen in the URL, and follow Back / Forward
  useEffect(() => {
    // The URL is only readable after hydration (the server renders Today), so this sets state here
    // eslint-disable-next-line react-hooks/set-state-in-effect
    applyPlace(readPlace());
    const onPop = () => applyPlace(readPlace());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function selectTune(id: string | null) {
    // Opening a tune is its own history entry (Back closes it); closing replaces it
    const p: Place = { view: 'tunes', tune: id ?? undefined };
    setSelectedTune(p.tune);
    if (id) window.history.pushState(p, '', placeUrl(p));
    else window.history.replaceState(p, '', placeUrl(p));
  }

  function openConcept(id: string) {
    setFoundationsConcept(id);
    navigate({ view: 'foundations', concept: id });
  }

  function openItem(id: string) {
    setHighlightItem(id);
    setView('items');
  }

  const [home, setHome] = useState<Omit<HomeData, 'library'> | null>(null);
  // 'pending' until we've decided whether to auto-build today's plan — avoids flashing an empty state.
  const [autoState, setAutoState] = useState<'pending' | 'done'>('pending');
  const autoTried = useRef(false);

  // Home dashboard data — one fetch of each source, refreshed whenever we return to the plan view
  // (e.g. right after logging a session, so the widgets reflect it immediately).
  useEffect(() => {
    if (mode !== 'plan') return;
    const today = todayKey();
    fetch('/api/session-log')
      .then(res => res.json())
      .then(logJson => {
        const configured = !logJson.error && logJson.configured !== false;
        const lastSession: HomeData['lastSession'] = configured ? logJson.lastSession ?? [] : [];
        setHome({
          configured,
          practicedDates: configured ? logJson.practicedDates ?? [] : [],
          dailyMinutes: configured ? logJson.dailyMinutes ?? {} : {},
          lastSession,
        });
        const practicedToday = configured ? lastSession.filter(r => r.practicedAt === today) : [];
        setTodayItems(practicedToday);

        // Auto-build today's plan once per visit: reuse today's saved plan if there is one;
        // otherwise generate — unless a session is already logged today (Home shows the recap).
        if (!autoTried.current) {
          autoTried.current = true;
          const cached = loadCachedBrief();
          const session = loadSession();
          if (cached && session?.stage === 'review') {
            // Every item was done but the session wasn't logged yet: straight back to rating it
            setBrief(cached);
            setActualMinutes(session.actuals);
            setChangedTempos(session.changedTempos);
            setMode('review');
            setAutoState('done');
            return;
          }
          if (cached && session?.stage === 'playing') {
            setSavedSession({ at: session.currentIndex + 1, of: session.items.length });
          }
          if (cached) setBrief(cached);
          else if (practicedToday.length === 0) generateBrief();
          setAutoState('done');
        }
      })
      .catch(() => setAutoState('done'));
  }, [mode]);

  // Goals changed anywhere in the app: rebuild today's plan around them — unless you've edited it
  // (then ask) or today's session is already logged (Home shows the recap).
  // (The handler is kept in a ref so the subscription doesn't need to change with every render.)
  const goalsChangedHandler = useRef<() => void>(() => {});
  useEffect(() => {
    goalsChangedHandler.current = () => {
      const action = onGoalsChange({
        onPlan: mode === 'plan',
        loggedToday: !!todayItems?.length,
        hasPlan: !!brief,
        edited: !!brief?.edited,
        sessionInProgress: !!savedSession,
      });
      if (action === 'ask') setGoalsChanged(true);
      else if (action === 'rebuild') generateBrief();
    };
  });
  useEffect(() => onGoalsChanged(() => goalsChangedHandler.current()), [onGoalsChanged]);

  const homeData: HomeData | null = home ? { ...home, library: library ?? [] } : null;

  // Keep the saved plan in step with edits (minutes, removals, chat changes).
  useEffect(() => {
    if (brief) saveCachedBrief(brief);
  }, [brief]);

  async function generateBrief(goalId?: string) {
    setLoading(true);
    setError('');
    setGoalsChanged(false);
    setPendingGoal(null);
    setMode('plan');
    try {
      const query = [goalId ? `goal=${encodeURIComponent(goalId)}` : '', coachQuery()].filter(Boolean).join('&');
      const res = await fetch(`/api/generate-brief${query ? `?${query}` : ''}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      // A new plan replaces any half-done session from the old one
      clearSession();
      setSavedSession(null);
      setBrief(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  // "Do it the usual way" on a coach change: keep a note of it (the coach learns from it), skip it
  // for the rest of today, and rebuild the plan without it
  async function usualWay(d: CoachDecisionView) {
    await fetch('/api/coach/override', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: d.id }) }).catch(() => {});
    skipToday(`${d.kind}:${d.goalId}`);
    generateBrief();
  }

  function adjustItemMinutes(notionId: string, delta: number) {
    setBrief(prev => {
      if (!prev) return prev;
      const items = prev.items.map(i =>
        i.notionId === notionId ? { ...i, minutes: Math.max(1, i.minutes + delta) } : i
      );
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0), edited: true };
    });
  }

  // The pre-session check: worked out from the plan on screen, so it follows every edit
  const check = brief ? checkPlan(brief, notNeeded) : null;

  function markNotNeeded(m: MissingMaterial) {
    const next = [...notNeeded, materialKey(m)];
    setNotNeeded(next);
    try {
      personStorage.setItem(NOT_NEEDED_KEY, JSON.stringify(next));
    } catch {
      // Storage unavailable: it's asked again next time
    }
  }

  /** Sheet music added from the check: the plan and the session both show it. */
  function sheetAdded(notionId: string, url: string) {
    setBrief(prev =>
      prev && {
        ...prev,
        items: prev.items.map(i => (i.notionId === notionId ? { ...i, sheetMusicUrl: url } : i)),
        log: prev.log.map(e => (e.id === notionId ? { ...e, sheetMusicUrl: url } : e)),
      }
    );
  }

  // Back on Today with a tune flagged: you may have just added its recording or chords
  const tuneFlagged = !!check?.missing.some(m => m.fix?.type === 'tune');
  useEffect(() => {
    if (view !== 'home' || !tuneFlagged) return;
    let cancelled = false;
    fetch('/api/tunes')
      .then(r => r.json())
      .then((j: { tunes?: Tune[] }) => {
        if (!cancelled && j.tunes) setBrief(prev => prev && { ...prev, tunes: { ...prev.tunes, ...tuneFacts(j.tunes!) } });
      })
      .catch(() => {}); // the flag stays, as the plan said
    return () => {
      cancelled = true;
    };
  }, [view, tuneFlagged]);

  // Drag-to-reorder on the home screen: move the dragged item to where it was dropped.
  // Start times, numbers and the time-split bar all derive from order, so they follow automatically,
  // and the effect above re-saves the cached plan.
  function reorderItems(activeId: string, overId: string) {
    setBrief(prev => {
      if (!prev) return prev;
      const from = prev.items.findIndex(i => i.notionId === activeId);
      const to = prev.items.findIndex(i => i.notionId === overId);
      if (from === -1 || to === -1) return prev;
      const items = [...prev.items];
      const [moved] = items.splice(from, 1);
      items.splice(to, 0, moved);
      return { ...prev, items, edited: true };
    });
  }

  function removeItem(notionId: string) {
    setBrief(prev => {
      if (!prev || prev.items.length <= 1) return prev;
      const items = prev.items.filter(i => i.notionId !== notionId);
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0), edited: true };
    });
  }

  function applyProposal(proposal: PlanProposal) {
    setBrief(prev => {
      if (!prev) return prev;
      let items = [...prev.items];

      const findInInventory = (topic?: string) =>
        topic ? prev.log.find(e => e.topic.toLowerCase() === topic.toLowerCase()) : undefined;

      if (proposal.action === 'remove') {
        items = items.filter(i => i.topic.toLowerCase() !== proposal.targetTopic?.toLowerCase());
      } else if (proposal.action === 'adjust_minutes') {
        items = items.map(i =>
          i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase() && proposal.minutes
            ? { ...i, minutes: proposal.minutes }
            : i
        );
      } else if (proposal.action === 'add') {
        const entry = findInInventory(proposal.newTopic);
        if (entry) {
          items.push({
            notionId: entry.id,
            topic: entry.topic,
            minutes: proposal.minutes ?? 10,
            why: proposal.reason,
            isTechnique: false,
          });
        }
      } else if (proposal.action === 'swap') {
        const entry = findInInventory(proposal.newTopic);
        const targetIndex = items.findIndex(i => i.topic.toLowerCase() === proposal.targetTopic?.toLowerCase());
        if (entry && targetIndex !== -1) {
          items[targetIndex] = {
            notionId: entry.id,
            topic: entry.topic,
            minutes: proposal.minutes ?? items[targetIndex].minutes,
            why: proposal.reason,
            isTechnique: false,
          };
        }
      }

      const totalMinutes = items.reduce((sum, i) => sum + i.minutes, 0);
      return { ...prev, items, totalMinutes, edited: true };
    });
  }

  if (mode === 'playing' && brief) {
    return (
      <SessionPlayer
        items={brief.items}
        log={brief.log}
        weakestTopic={brief.weakestTopic}
        youtube={brief.youtube}
        onComplete={(actuals, tempos) => {
          setActualMinutes(actuals);
          setChangedTempos(tempos);
          setMode('review');
        }}
        onExit={() => {
          setSavedSession(null);
          setMode('plan');
        }}
      />
    );
  }

  if (mode === 'review' && brief) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Log today&apos;s session</CardTitle>
        </CardHeader>
        <CardContent>
          <SessionFeedback
            // Routine items (the warm-up) aren't in the Notion log — add stand-in entries so
            // they can be rated and logged to session_log like the rest.
            log={[
              ...brief.log,
              ...brief.items.filter(i => isRoutineId(i.notionId)).map(i => routineLogEntry(i.notionId, i.topic)),
            ]}
            actualMinutes={actualMinutes}
            changedTempos={changedTempos}
            itemMeta={Object.fromEntries(brief.items.map(i => [i.notionId, { key: i.key, pattern: i.pattern, keys: i.assignment?.keys }]))}
            onLogged={() => {
              refreshPractice(); // goal progress, ratings and practice items reflect the session
              clearSession();
              setSavedSession(null);
              saveCachedBrief(null);
              setBrief(null);
              setActualMinutes({});
              setChangedTempos({});
              setShowGenerator(false);
              setMode('plan');
            }}
          />
        </CardContent>
      </Card>
    );
  }

  // Large title → small title in the top bar once it scrolls out of view
  const pageTitle = view === 'home' ? 'Today' : view === 'quiz' ? 'Quiz' : 'Library';

  const goalToday = brief?.goal?.title ?? brief?.focusLine?.focus;

  // Start a session on one goal (from its card's play button)
  function practiceGoal(goalId: string) {
    setView('home');
    // Don't throw away a plan you've edited (or a session you've started) without asking
    if ((brief?.edited || savedSession) && !loading) {
      setPendingGoal(goalId);
      // On a phone the question is in the session sheet, so open it
      if (window.matchMedia('(max-width: 639.98px)').matches) setSessionOpen(true);
    } else generateBrief(goalId);
  }

  function startSession() {
    setSessionOpen(false);
    setMode('playing');
  }

  const loggedToday = !!todayItems?.length && !showGenerator && !brief;

  // The session's whole content: the tile on iPad and laptop, the sheet behind the bar on a phone
  const sessionBody = loggedToday ? (
    <TodayRecap
      items={todayItems ?? []}
      onGenerateAnother={() => {
        setShowGenerator(true);
        generateBrief();
      }}
    />
  ) : (
    <div className="flex flex-col gap-4">
      {/* Fallback only — normally the plan builds itself. Shown if generation failed. */}
      {!brief && !loading && autoState === 'done' && (
        <div className="flex flex-col gap-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2>{error ? "Couldn't build today's plan" : 'Ready when you are'}</h2>
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          </div>
          <Button size="lg" onClick={() => generateBrief()} className="shrink-0 pointer-coarse:h-11">
            {error ? 'Try again' : 'Build today\'s plan'}
          </Button>
        </div>
      )}
      {(loading || (!brief && autoState === 'pending')) && (
        <div className="flex flex-col gap-4" aria-live="polite" aria-busy="true">
          <PlanLoader fresh={!!brief} />
          {!brief && (
            <>
              <div className="h-3 w-full animate-pulse rounded-full bg-muted" />
              <div className="grid gap-3 sm:grid-cols-2 lg:flex">
                {[0, 1, 2, 3, 4].map(i => (
                  <div key={i} className="h-32 animate-pulse rounded-inset bg-muted/60 lg:flex-1" />
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {error && brief && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {pendingGoal && brief && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm" role="alert">
          <span>
            Rebuild today&apos;s plan around this goal? {savedSession ? 'Your session in progress' : 'Your edits'} will be lost.
          </span>
          <span className="flex gap-1">
            <Button size="xs" onClick={() => generateBrief(pendingGoal)} className="pointer-coarse:h-11">
              Replace plan
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setPendingGoal(null)} className="pointer-coarse:h-11">
              Keep this plan
            </Button>
          </span>
        </div>
      )}
      {goalsChanged && brief && !loading && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
          <span>Your goals changed. Rebuild today&apos;s plan? Your edits will be lost.</span>
          <span className="flex gap-1">
            <Button size="xs" onClick={() => generateBrief()}>Rebuild plan</Button>
            <Button size="xs" variant="ghost" onClick={() => setGoalsChanged(false)}>Keep this plan</Button>
          </span>
        </div>
      )}
      {brief && (
        <>
          {/* Summary, then the plan's actions side by side: same height, Start the only filled one */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex flex-col gap-1">
              <p className="text-4xl font-semibold tabular-nums leading-none">
                {brief.totalMinutes}
                <span className="ml-1.5 text-base font-normal text-muted-foreground">min</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {brief.items.length} item{brief.items.length === 1 ? '' : 's'}
                {goalToday ? ` · ${goalToday}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              {savedSession && (
                <Button
                  size="lg"
                  variant="ghost"
                  disabled={loading}
                  className="order-last w-full px-5 text-muted-foreground sm:order-none sm:w-auto pointer-coarse:h-12"
                  onClick={() => {
                    clearSession();
                    setSavedSession(null);
                  }}
                >
                  Start over
                </Button>
              )}
              {/* On a phone Regenerate is just its icon, so both fit on one line */}
              <Button
                size="lg"
                variant="secondary"
                onClick={() => generateBrief()}
                disabled={loading}
                className="w-12 px-0 sm:w-auto sm:px-5 pointer-coarse:h-12"
              >
                <RefreshCw className={cn('size-4', loading && 'animate-spin')} aria-hidden />
                <span className="sr-only sm:not-sr-only">{loading ? 'Regenerating…' : 'Regenerate'}</span>
              </Button>
              <Button
                size="lg"
                onClick={startSession}
                disabled={loading}
                className="flex-1 px-6 font-semibold sm:flex-none pointer-coarse:h-12"
              >
                <Play className="size-4 fill-current" aria-hidden />
                {savedSession ? `Resume · item ${savedSession.at} of ${savedSession.of}` : 'Start session'}
              </Button>
            </div>
          </div>

          {/* Time split by the session's four parts (warm-up, technique, new material, fun):
              one segment per item, coloured by part. The names and minutes are on the cards below */}
          <ol className="flex w-full gap-2" aria-label="Time by part">
            {groupByPart(brief.items).map((g, gi) => {
              const minutes = g.items.reduce((sum, { item }) => sum + item.minutes, 0);
              return (
                <li key={`${g.part}-${gi}`} className="flex min-w-0 flex-col gap-1.5" style={{ flexGrow: minutes, flexBasis: 0 }}>
                  <span className="flex h-2 gap-0.5" aria-hidden>
                    {g.items.map(({ item }) => (
                      <span
                        key={item.notionId}
                        title={`${item.topic} · ${item.minutes} min`}
                        className="h-full rounded-full"
                        style={{ flexGrow: item.minutes, background: partColor(g.part) }}
                      />
                    ))}
                  </span>
                  <span className="sr-only">
                    {PART_LABEL[g.part]} {minutes} min
                  </span>
                </li>
              );
            })}
          </ol>

          {brief.coachPaused && <p className="text-sm text-muted-foreground">{brief.coachPaused}</p>}
          {!!brief.goalCheck?.length && <GoalCheckNotice stale={brief.goalCheck} />}

          {check && (
            <MissingMaterials
              missing={check.missing}
              onAdded={sheetAdded}
              onOpenTune={id => {
                setSessionOpen(false);
                navigate({ view: 'tunes', tune: id });
              }}
              onNotNeeded={markNotNeeded}
            />
          )}

          {brief.coach && <CoachDecisions decisions={brief.coach.decisions} onUsualWay={usualWay} />}

          {brief.repeatWarning && (
            <p className="rounded-inset border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
              Same items as your last session.
            </p>
          )}

          <SessionTimeline
            orientation="horizontal"
            items={brief.items}
            weakestTopic={brief.weakestTopic}
            youtube={brief.youtube}
            onAdjustMinutes={adjustItemMinutes}
            onRemove={removeItem}
            onReorder={reorderItems}
            stats={brief.log}
            materials={check?.byItem}
          />
        </>
      )}
    </div>
  );

  const barState: SessionBarState = loggedToday
    ? { kind: 'done', minutes: (todayItems ?? []).reduce((sum, i) => sum + i.minutesPracticed, 0), count: (todayItems ?? []).length }
    : loading || (!brief && autoState === 'pending')
      ? { kind: 'planning' }
      : !brief
        ? { kind: 'failed', error: !!error }
        : {
            kind: 'ready',
            count: brief.items.length,
            minutes: brief.totalMinutes,
            goal: goalToday,
            resume: savedSession,
            notice: error
              ? { text: "Couldn't build a new plan", error: true }
              : goalsChanged || pendingGoal
                ? { text: 'Goals changed. Rebuild?' }
                : check?.missing.length && !savedSession
                  ? { text: check.missing.length === 1 ? check.missing[0].message : `${check.missing.length} things missing` }
                  : undefined,
          };

  return (
    <div className={cn('flex flex-col gap-6 pb-20', view === 'home' ? 'max-sm:pb-40' : 'max-sm:pb-24')}>
      {/* Top bar: app name, the three tabs, theme toggle. Sticks to the top as you scroll. On a phone
          the tabs are at the bottom instead (below) */}
      {/* A translucent bar, like an iOS navigation bar. Once the large title scrolls away, its
          small version shows here */}
      <header className="sticky top-0 z-20 -mx-4 -mt-4 flex items-center gap-2 border-b border-border bg-material px-4 py-2 backdrop-blur-xl backdrop-saturate-150 lg:-mx-8 lg:-mt-8 lg:px-8">
        <span className="min-w-28 font-heading text-lg font-bold text-foreground max-sm:flex-1">
          {condensed ? pageTitle : 'Blue Bridge'}
        </span>
        <div className="flex min-w-0 flex-1 justify-center max-sm:hidden">
          <nav aria-label="Main" className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control bg-secondary p-0.5">
            {TABS.map(({ tab, label, icon: Icon }) => {
              const active = tabOf(view) === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setView(tab === 'library' ? lastLibrary : tab)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-4 py-1.5 text-sm font-medium outline-none transition duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] pointer-coarse:min-h-11',
                    active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  {label}
                </button>
              );
            })}
          </nav>
        </div>
        <CoachToggle />
        <AccountButton person={person} />
      </header>

      {/* Main area */}
      <div className="w-full min-w-0">
        {view === 'home' && (
          <div className="grid auto-rows-min gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="flex flex-col gap-0.5 pt-2 md:col-span-2 xl:col-span-4">
              <h1 ref={titleRef}>Today</h1>
              <small><TodayDate /></small>
            </div>

            {/* The weekly review that ran by itself before your lesson, for two days */}
            <WeeklyReviewToday className="md:col-span-2 xl:col-span-4" />

            {/* What you're working toward, then the session that serves it */}
            <GoalsWidget onPractice={practiceGoal} className="md:col-span-2 xl:col-span-4" />

            {/* The session — full-width hero tile, content laid out left-to-right. A phone gets SessionBar instead */}
            <Widget icon={<Music />} label="Session" className="max-sm:hidden md:col-span-2 xl:col-span-4">
              {sessionBody}
            </Widget>

            {/* Then the numbers: one row of equal tiles that support the plan rather than compete with it */}
            {home ? (
              <>
                <h2 className="sr-only">Progress</h2>
                <WeekWidget data={homeData!} />
                <StreakWidget data={homeData!} />
                <LastSessionWidget data={homeData!} />
                {/* A few minutes of theory and ear outside the session (opens the Quiz tab) */}
                <DailyQuizTile />
              </>
            ) : (
              [0, 1, 2, 3].map(i => <div key={i} className="h-40 animate-pulse rounded-surface bg-muted/60" />)
            )}
          </div>
        )}

        {view === 'quiz' && <QuizPage titleRef={titleRef} />}

        {/* Library: its own tabs, then the screen */}
        {tabOf(view) === 'library' && (
          <div className="mb-5 flex flex-col gap-3 pt-2">
            <h1 ref={titleRef}>Library</h1>
            {/* Segmented control */}
            <nav aria-label="Library" className="inline-flex items-center gap-0.5 rounded-control bg-secondary p-0.5 self-start max-w-full overflow-x-auto">
              {LIBRARY_TABS.map(({ view: v, label, icon: Icon }) => (
                <button
                  key={v}
                  type="button"
                  aria-current={view === v ? 'page' : undefined}
                  onClick={() => setView(v)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 py-1.5 text-sm font-medium outline-none transition duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] pointer-coarse:min-h-11 shrink-0',
                    view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Icon className="hidden size-4 sm:block" aria-hidden />
                  {label}
                </button>
              ))}
            </nav>
          </div>
        )}
        {view === 'items' && (
          <PracticeItemsPage onOpenConcept={openConcept} highlightId={highlightItem} onPickTune={() => setView('tunes')} />
        )}
        {view === 'foundations' && (
          // Keyed by concept so a cross-link opens it fresh
          <FoundationsView key={foundationsConcept} initialConceptId={foundationsConcept} onOpenItem={openItem} />
        )}
        {view === 'tunes' && (
          <TunesView
            onOpenConcept={openConcept}
            selectedId={selectedTune ?? null}
            onSelect={selectTune}
          />
        )}
      </div>

      {/* A phone's bottom bar, in reach of your thumb: the session (on Today), then the tabs.
          No line above it: the page fades out behind it. Tabs are icons; the current one sits in a soft pill */}
      <div className="fixed inset-x-0 bottom-0 z-30 bg-background pb-[env(safe-area-inset-bottom)] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-8 before:bg-linear-to-t before:from-background before:to-transparent sm:hidden">
        {view === 'home' && (
          <SessionBar state={barState} onExpand={() => setSessionOpen(true)} onStart={startSession} onBuild={() => generateBrief()} />
        )}
        <nav aria-label="Main" className="grid h-14 grid-cols-3 items-center px-6">
          {TABS.map(({ tab, label, icon: Icon }) => {
            const active = tabOf(view) === tab;
            return (
              <button
                key={tab}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setView(tab === 'library' ? lastLibrary : tab)}
                className={cn(
                  'mx-auto flex h-11 w-17 items-center justify-center rounded-full outline-none transition duration-200 ease-spring focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]',
                  active ? 'bg-foreground/10 text-foreground' : 'text-muted-foreground'
                )}
              >
                <Icon className={cn('size-6', active && 'fill-current [fill-opacity:0.25]')} aria-hidden />
                <span className="sr-only">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
      {view === 'home' && (
        <Dialog open={sessionOpen} onOpenChange={setSessionOpen}>
          {/* Solid, so the bar behind doesn't show through */}
          <DialogContent className="bg-popover">
            <DialogHeader>
              <DialogTitle>Session</DialogTitle>
            </DialogHeader>
            {sessionBody}
          </DialogContent>
        </Dialog>
      )}

      {/* Music Coach — docked right-hand panel, opened from the Coach button in the top bar */}
      <ChatOverlay
        log={brief?.log ?? []}
        plan={brief ? briefAsPlanText(brief) : ''}
        onApplyProposal={applyProposal}
      />
    </div>
  );
}
