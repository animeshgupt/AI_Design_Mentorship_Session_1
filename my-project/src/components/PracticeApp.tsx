'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BookOpen, House, Library, Music, Play, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/theme-toggle';
import ChatOverlay from '@/components/ChatOverlay';
import InventoryTable from '@/components/InventoryTable';
import FoundationsView from '@/components/FoundationsView';
import SessionTimeline, { itemColor } from '@/components/SessionTimeline';
import SessionFeedback from '@/components/SessionFeedback';
import SessionPlayer from '@/components/SessionPlayer';
import TodayRecap from '@/components/TodayRecap';
import {
  GoalsWidget,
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

type View = 'home' | 'library' | 'foundations';

const NAV_ITEMS: { view: View; label: string; icon: typeof House }[] = [
  { view: 'home', label: 'Home', icon: House },
  { view: 'library', label: 'Library', icon: Library },
  { view: 'foundations', label: 'Foundations', icon: BookOpen },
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
};

type Brief = {
  items: BriefItem[];
  totalMinutes: number;
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  log: PracticeLogEntry[];
  repeatWarning?: boolean;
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
  const [brief, setBrief] = useState<Brief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<Mode>('plan');
  const [actualMinutes, setActualMinutes] = useState<Record<string, number>>({});
  const [changedTempos, setChangedTempos] = useState<Record<string, number>>({});
  const [todayItems, setTodayItems] = useState<TodayItem[] | null>(null);
  const [showGenerator, setShowGenerator] = useState(false);
  const [view, setView] = useState<View>('home');

  const [home, setHome] = useState<HomeData | null>(null);
  // 'pending' until we've decided whether to auto-build today's plan — avoids flashing an empty state.
  const [autoState, setAutoState] = useState<'pending' | 'done'>('pending');
  const autoTried = useRef(false);

  // Home dashboard data — one fetch of each source, refreshed whenever we return to the plan view
  // (e.g. right after logging a session, so the widgets reflect it immediately).
  useEffect(() => {
    if (mode !== 'plan') return;
    const today = todayKey();
    Promise.all([
      fetch('/api/session-log').then(res => res.json()),
      fetch('/api/goals').then(res => res.json()),
      fetch('/api/inventory').then(res => res.json()),
    ])
      .then(([logJson, goalsJson, invJson]) => {
        const configured = !logJson.error && logJson.configured !== false;
        const lastSession: HomeData['lastSession'] = configured ? logJson.lastSession ?? [] : [];
        setHome({
          configured,
          practicedDates: configured ? logJson.practicedDates ?? [] : [],
          dailyMinutes: configured ? logJson.dailyMinutes ?? {} : {},
          lastSession,
          goals: goalsJson.configured ? goalsJson.goals ?? [] : [],
          library: invJson.log ?? [],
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

  // Keep the saved plan in step with edits (minutes, removals, chat changes).
  useEffect(() => {
    if (brief) saveCachedBrief(brief);
  }, [brief]);

  async function generateBrief() {
    setLoading(true);
    setError('');
    setMode('plan');
    try {
      const res = await fetch('/api/generate-brief');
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
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0) };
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
      return { ...prev, items };
    });
  }

  function removeItem(notionId: string) {
    setBrief(prev => {
      if (!prev || prev.items.length <= 1) return prev;
      const items = prev.items.filter(i => i.notionId !== notionId);
      return { ...prev, items, totalMinutes: items.reduce((sum, i) => sum + i.minutes, 0) };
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
      return { ...prev, items, totalMinutes };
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
            log={brief.log}
            actualMinutes={actualMinutes}
            changedTempos={changedTempos}
            onLogged={() => {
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

        <nav aria-label="Main" className="flex gap-1 lg:flex-1 lg:flex-col">
          {NAV_ITEMS.map(({ view: v, label, icon: Icon }) => (
            <Button
              key={v}
              variant={view === v ? 'secondary' : 'ghost'}
              aria-current={view === v ? 'page' : undefined}
              onClick={() => setView(v)}
              className={cn('flex-1 justify-start gap-2 lg:flex-none', view !== v && 'text-muted-foreground')}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </Button>
          ))}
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
                    onClick={generateBrief}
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
                      <Button size="lg" onClick={generateBrief} className="shrink-0 pointer-coarse:h-11">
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
                            {brief.items.length} item{brief.items.length === 1 ? '' : 's'} · review and adjust, then start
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
                <WeekWidget data={home} className="md:col-span-2" />
                <StreakWidget data={home} />
                <GoalsWidget data={home} onOpenLibrary={() => setView('library')} />
                <LastSessionWidget data={home} className="md:col-span-1 xl:col-span-2" />
                <LibraryWidget data={home} onOpenLibrary={() => setView('library')} className="md:col-span-1 xl:col-span-2" />
              </>
            ) : (
              ['md:col-span-2', '', '', 'xl:col-span-2', 'xl:col-span-2'].map((span, i) => (
                <div key={i} className={cn('h-40 animate-pulse rounded-surface bg-muted/60', span)} />
              ))
            )}
          </div>
        )}

        {/* InventoryTable renders its own Goals and Library cards as separate frames */}
        {view === 'library' && <InventoryTable />}
        {view === 'foundations' && <FoundationsView />}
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
