'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BookOpen, Disc3, House, ListChecks, Music, Play, RefreshCw, Target } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/theme-toggle';
import ChatOverlay from '@/components/ChatOverlay';
import FoundationsView from '@/components/FoundationsView';
import TunesView from '@/components/TunesView';
import { GoalsPage, GoalsWidget } from '@/components/Goals';
import { PracticeItemsPage } from '@/components/PracticeItems';
import { PracticeDataProvider, usePracticeData } from '@/components/PracticeData';
import { isRoutineId, routineLogEntry } from '@/lib/routine';
import SessionTimeline, { itemColor } from '@/components/SessionTimeline';
import SessionFeedback from '@/components/SessionFeedback';
import SessionPlayer from '@/components/SessionPlayer';
import TodayRecap from '@/components/TodayRecap';
import {
  LastSessionWidget,
  LibraryWidget,
  StreakWidget,
  WeekWidget,
  Widget,
  type HomeData,
} from '@/components/HomeWidgets';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';
import { localDateKey } from '@/lib/dates';

type Mode = 'plan' | 'playing' | 'review';

type View = 'home' | 'goals' | 'items' | 'foundations' | 'tunes';

type NavItem = { view: View; label: string; icon: typeof House };

// Side navigation: Home on its own, then the Library group (a header, not a link) holding
// everything you browse — your practice items, the Foundations reference and the tunes.
const HOME_NAV: NavItem = { view: 'home', label: 'Home', icon: House };
const LIBRARY_NAV: NavItem[] = [
  { view: 'goals', label: 'Goals', icon: Target },
  { view: 'items', label: 'Practice items', icon: ListChecks },
  { view: 'foundations', label: 'Foundations', icon: BookOpen },
  { view: 'tunes', label: 'Tunes', icon: Disc3 },
];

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
};

type Brief = {
  items: BriefItem[];
  totalMinutes: number;
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  log: PracticeLogEntry[];
  repeatWarning?: boolean;
  goal?: { kind: 'tune' | 'skill'; title: string }; // the goal the session is built around
  edited?: boolean; // you changed it (minutes, order, removals, chat) — don't rebuild it silently
};

// Today's brief is saved per day in this browser, so refreshing or coming back later shows the
// same plan (and keeps minute edits) instead of calling Claude again. Regenerate replaces it.
function todayKey(): string {
  return localDateKey();
}
const BRIEF_CACHE_PREFIX = 'jazz-coach:brief:';

function loadCachedBrief(): Brief | null {
  try {
    const raw = localStorage.getItem(BRIEF_CACHE_PREFIX + todayKey());
    return raw ? (JSON.parse(raw) as Brief) : null;
  } catch {
    return null;
  }
}

function saveCachedBrief(brief: Brief | null) {
  try {
    // Drop any earlier days' plans so storage doesn't accumulate.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(BRIEF_CACHE_PREFIX) && k !== BRIEF_CACHE_PREFIX + todayKey()) localStorage.removeItem(k);
    }
    if (brief) localStorage.setItem(BRIEF_CACHE_PREFIX + todayKey(), JSON.stringify(brief));
    else localStorage.removeItem(BRIEF_CACHE_PREFIX + todayKey());
  } catch {
    // Storage unavailable (private mode etc.) — the plan just won't survive a refresh.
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

export default function PracticeApp() {
  return (
    <PracticeDataProvider>
      <PracticeAppInner />
    </PracticeDataProvider>
  );
}

function PracticeAppInner() {
  const { log: library, onGoalsChanged, refresh: refreshPractice } = usePracticeData();
  // Goals changed after today's plan was edited: offer to rebuild instead of discarding the edits
  const [goalsChanged, setGoalsChanged] = useState(false);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('plan');
  const [actualMinutes, setActualMinutes] = useState<Record<string, number>>({});
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>({});
  const [todayItems, setTodayItems] = useState<TodayItem[] | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);
  const [view, setView] = useState<View>('home');
  // Cross-links between Library views: the concept or practice item a link asked to open
  const [foundationsConcept, setFoundationsConcept] = useState<string | undefined>(undefined);
  const [highlightItem, setHighlightItem] = useState<string | undefined>(undefined);

  function openConcept(id: string) {
    setFoundationsConcept(id);
    setView('foundations');
  }

  function openItem(id: string) {
    setHighlightItem(id);
    setView('items');
  }

  function navButton({ view: v, label, icon: Icon }: NavItem) {
    return (
      <Button
        key={v}
        variant={view === v ? 'secondary' : 'ghost'}
        aria-current={view === v ? 'page' : undefined}
        onClick={() => setView(v)}
        className={cn('justify-start gap-2', view !== v && 'text-muted-foreground')}
      >
        <Icon className="size-4" aria-hidden />
        {label}
      </Button>
    );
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
      if (mode !== 'plan' || (todayItems?.length && !brief)) return;
      if (brief?.edited) setGoalsChanged(true);
      else generateBrief();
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
    setMode('plan');
    try {
      const res = await fetch(goalId ? `/api/generate-brief?goal=${encodeURIComponent(goalId)}` : '/api/generate-brief');
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setBrief(data);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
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
        onExit={() => setMode('plan')}
      />
    );
  }

  if (mode === 'review' && brief) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Log Today's Session</CardTitle>
          <CardDescription>Confirm minutes and rate how each item went</CardDescription>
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
            itemMeta={Object.fromEntries(brief.items.map(i => [i.notionId, { key: i.key, pattern: i.pattern }]))}
            onLogged={() => {
              refreshPractice(); // goal progress, ratings and practice items reflect the session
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

  return (
    <div className="flex flex-col gap-6 items-start lg:flex-row pb-20 lg:pl-56">
      {/* Side rail — app title, navigation, theme toggle. Pinned full-height on desktop; a top bar on mobile */}
      <aside className="flex w-full shrink-0 flex-col gap-3 rounded-surface border border-border bg-card p-2 text-card-foreground lg:fixed lg:inset-y-0 lg:left-0 lg:z-10 lg:w-56 lg:gap-6 lg:rounded-none lg:border-0 lg:border-r lg:p-3">
        <div className="flex items-center justify-between px-2 lg:pt-2">
          <span className="font-heading text-xl font-semibold text-foreground">Jazz Coach</span>
          <div className="lg:hidden">
            <ThemeToggle />
          </div>
        </div>

        <nav aria-label="Main" className="flex flex-wrap items-center gap-1 lg:flex-1 lg:flex-col lg:flex-nowrap lg:items-stretch">
          {navButton(HOME_NAV)}
          {/* Library group: a label, then its views. A row on mobile, a list on desktop */}
          <div role="group" aria-labelledby="nav-library" className="flex flex-wrap items-center gap-1 lg:mt-4 lg:flex-col lg:items-stretch">
            <small id="nav-library" className="px-2 text-muted-foreground lg:pb-1">
              Library
            </small>
            {LIBRARY_NAV.map(navButton)}
          </div>
        </nav>

        <div className="hidden lg:block">
          <ThemeToggle />
        </div>
      </aside>

      {/* Main area */}
      <div className="w-full min-w-0 flex-1">
        {view === 'home' && (
          <div className="grid auto-rows-min gap-4 md:grid-cols-2 xl:grid-cols-4">
            <h1 className="sr-only">Home</h1>

            {/* Today's session — full-width hero tile, content laid out left-to-right */}
            <Widget
              icon={<Music />}
              label="Today's session"
              className="md:col-span-2 xl:col-span-4"
              action={
                brief && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => generateBrief()}
                    disabled={loading}
                    className="text-muted-foreground pointer-coarse:h-11 pointer-coarse:px-4"
                  >
                    <RefreshCw className={cn(loading && 'animate-spin')} aria-hidden />
                    {loading ? 'Regenerating…' : 'Regenerate'}
                  </Button>
                )
              }
            >
              {todayItems && todayItems.length > 0 && !showGenerator && !brief ? (
                <TodayRecap
                  items={todayItems}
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
                        {error ? (
                          <p className="text-sm text-destructive" role="alert">{error}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Build a sequenced, time-boxed plan from what you&apos;ve been practicing — and what you haven&apos;t.
                          </p>
                        )}
                      </div>
                      <Button size="lg" onClick={() => generateBrief()} className="shrink-0 pointer-coarse:h-11">
                        {error ? 'Try again' : 'Build today\'s plan'}
                      </Button>
                    </div>
                  )}
                  {(loading || (!brief && autoState === 'pending')) && (
                    <div className="flex flex-col gap-4" aria-live="polite" aria-busy="true">
                      <p className="text-sm text-muted-foreground">
                        {brief ? 'Building a fresh plan…' : 'Building today\'s plan from your Library and recent sessions…'}
                      </p>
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
                  {goalsChanged && brief && !loading && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
                      <span>Your goals changed. Rebuild today&apos;s plan around them? Your edits to this plan will be replaced.</span>
                      <span className="flex gap-1">
                        <Button size="xs" onClick={() => generateBrief()}>Rebuild plan</Button>
                        <Button size="xs" variant="ghost" onClick={() => setGoalsChanged(false)}>Keep this plan</Button>
                      </span>
                    </div>
                  )}
                  {brief && (
                    <>
                      {/* Summary + the one primary action. Regenerate lives in the tile header. */}
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                        <div className="flex flex-col gap-1">
                          <p className="text-4xl font-semibold tabular-nums leading-none">
                            {brief.totalMinutes}
                            <span className="ml-1.5 text-base font-normal text-muted-foreground">min</span>
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {brief.items.length} item{brief.items.length === 1 ? '' : 's'}
                            {brief.goal ? ` · built around ${brief.goal.title}` : ''} · review and adjust, then start
                          </p>
                        </div>
                        <Button size="lg" onClick={() => setMode('playing')} disabled={loading} className="w-full sm:w-auto pointer-coarse:h-12">
                          <Play aria-hidden />
                          Approve &amp; Start
                        </Button>
                      </div>

                      {/* Time split — one segment per item, colour-matched to the card accents below */}
                      <div className="flex h-2 w-full gap-1" aria-hidden>
                        {brief.items.map((item, i) => (
                          <div
                            key={item.notionId}
                            title={`${item.topic} · ${item.minutes} min`}
                            className="h-full rounded-full"
                            style={{ flexGrow: item.minutes, background: itemColor(i) }}
                          />
                        ))}
                      </div>

                      {brief.repeatWarning && (
                        <p className="rounded-inset border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
                          This looks identical to your last session — same items. Consider regenerating or adjusting before you start.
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
                      />
                    </>
                  )}
                </div>
              )}
            </Widget>

            {home ? (
              <>
                <WeekWidget data={homeData!} className="md:col-span-2" />
                <StreakWidget data={homeData!} />
                <GoalsWidget onSeeAll={() => setView('goals')} />
                <LastSessionWidget data={homeData!} className="md:col-span-1 xl:col-span-2" />
                <LibraryWidget
                  data={homeData!}
                  onOpenLibrary={() => setView('items')}
                  className="md:col-span-1 xl:col-span-2"
                />
              </>
            ) : (
              ['md:col-span-2', '', '', 'xl:col-span-2', 'xl:col-span-2'].map((span, i) => (
                <div key={i} className={cn('h-40 animate-pulse rounded-surface bg-muted/60', span)} />
              ))
            )}
          </div>
        )}

        {/* Library views */}
        {view === 'goals' && (
          <GoalsPage
            onPractice={goalId => {
              setView('home');
              generateBrief(goalId);
            }}
          />
        )}
        {view === 'items' && <PracticeItemsPage onOpenConcept={openConcept} highlightId={highlightItem} />}
        {view === 'foundations' && (
          // Keyed by concept so a cross-link opens it fresh
          <FoundationsView key={foundationsConcept} initialConceptId={foundationsConcept} onOpenItem={openItem} />
        )}
        {view === 'tunes' && <TunesView onOpenConcept={openConcept} />}
      </div>

      {/* Coach Chat — floating Music Coach button (bottom-right) that expands the chat as an overlay */}
      <ChatOverlay
        log={brief?.log ?? []}
        plan={brief ? briefAsPlanText(brief) : ''}
        onApplyProposal={applyProposal}
        subtitle="Build your library or get coaching mid-session"
      />
    </div>
  );
}
