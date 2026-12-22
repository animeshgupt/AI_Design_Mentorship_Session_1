'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Disc3, ExternalLink, Target, X } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getConcept } from '@/lib/library';
import { ERA_LABEL, readableLabel, thumbnailUrl, tuneCatalog, tunes as catalogTunes, writtenKey, type Era, type Tune } from '@/lib/tunes';
import AddFromYouTube from '@/components/AddFromYouTube';
import { GoalButton } from '@/components/Goals';
import { usePracticeData } from '@/components/PracticeData';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import TunePlayer from '@/components/TunePlayer';

// True at laptop width and up (Tailwind's lg): the tune detail sits beside the grid there,
// and opens as a sheet over it on tablets and phones (below the grid it was out of sight).
function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return wide;
}

const ERAS: { value: Era | 'all'; label: string }[] = [
  { value: 'all', label: 'Any era' },
  ...(Object.entries(ERA_LABEL) as [Era, string][]).map(([value, label]) => ({ value, label })),
];

// Labels for a tune's guessed fields ("key and feel are the coach's guesses")
const GUESS_LABEL: Record<string, string> = { composer: 'composer', concertKey: 'key', feel: 'feel', timeSignature: 'time signature' };

const inputClass =
  'w-full rounded-control border border-input bg-background px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

// Key, feel and tempo in one line, written pitch only: "F major · Swing · Medium"
function detailsLine(tune: Tune): string {
  return [writtenKey(tune.concertKey), readableLabel(tune.feel), readableLabel(tune.tempo)].filter(Boolean).join(' · ');
}

// Square cover art. Falls back, image by image, if one fails to load: the album cover →
// the recording's YouTube thumbnail (cropped square) → a typographic tile with the title.
function Thumbnail({ tune, className }: { tune: Tune; className?: string }) {
  const sources = [
    tune.albumArt?.url,
    tune.recordings[0] ? thumbnailUrl(tune.recordings[0].youtubeId) : undefined,
  ].filter((u): u is string => !!u);
  const [failed, setFailed] = useState(0);
  const src = sources[failed];

  if (!src) {
    return (
      <div
        className={cn(
          'flex aspect-square w-full items-end overflow-hidden rounded-inset bg-primary p-3 text-primary-foreground',
          className
        )}
      >
        <span className="font-heading text-base leading-tight font-bold text-balance hyphens-auto">{tune.title}</span>
      </div>
    );
  }
  const alt = tune.albumArt && failed === 0 ? `${tune.albumArt.album} by ${tune.albumArt.artist}` : tune.title;
  return (
    // Plain lazy <img>: covers come from a few remote hosts at fixed sizes, so next/image
    // (and its remote-host config) adds nothing here.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={src}
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(f => f + 1)}
      className={cn('aspect-square w-full rounded-inset bg-muted object-cover', className)}
    />
  );
}

// One poster tile: a large rounded thumbnail that lifts on hover/focus (a TV-shelf feel),
// a status pill on the image, and the title and details underneath.
function TuneTile({
  tune,
  isGoal,
  selected,
  onSelect,
  className,
}: {
  tune: Tune;
  isGoal: boolean; // an active goal: a small "Goal" badge on the cover
  selected: boolean;
  onSelect: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? 'true' : undefined}
      className={cn('group flex w-full flex-col gap-2.5 text-left outline-none', className)}
    >
      <span
        className={cn(
          'relative block overflow-hidden rounded-inset bg-muted shadow-sm ring-1 ring-foreground/5 transition duration-300 ease-out',
          'motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:scale-[1.04] group-hover:shadow-xl',
          'motion-safe:group-focus-visible:-translate-y-1 motion-safe:group-focus-visible:scale-[1.04] group-focus-visible:shadow-xl group-focus-visible:ring-2 group-focus-visible:ring-ring',
          selected && 'ring-2 ring-primary'
        )}
      >
        <Thumbnail tune={tune} />
        {/* Soft sheen across the top on hover, like light catching a glossy tile */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/25 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100"
        />
        {isGoal && (
          <Badge variant="secondary" className="absolute top-2 left-2 shadow-sm">
            <Target aria-hidden />
            Goal
          </Badge>
        )}
      </span>
      <span className="flex flex-col gap-0.5 px-0.5">
        <span className="line-clamp-2 text-sm leading-snug font-medium text-foreground">{tune.title}</span>
        <small className="truncate text-muted-foreground">
          {[tune.composer, detailsLine(tune)].filter(Boolean).join(' · ')}
        </small>
      </span>
    </button>
  );
}

const GRID = 'grid grid-cols-2 gap-x-5 gap-y-6 pt-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';

// The jazz standards catalogue: covers, search and era. "Set as goal" (the one way a tune enters
// your practice) is on each tune; your goals and practice items have their own pages.
export default function TunesView({
  onOpenConcept,
  selectedId: selectedProp,
  onSelect,
}: {
  onOpenConcept?: (conceptId: string) => void;
  // The open tune, when the page keeps it in the URL; otherwise this view keeps it itself
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
}) {
  // Your practice items, from the shared store: updates as soon as a goal adds some
  const { log: sharedLog, goals } = usePracticeData();
  const log = useMemo(() => sharedLog ?? [], [sharedLog]);
  const goalTunes = useMemo(
    () => new Set((goals?.goals ?? []).filter(g => g.status === 'active' && g.tuneId).map(g => g.tuneId!)),
    [goals]
  );
  const [era, setEra] = useState<Era | 'all'>('all');
  // Starts with the built-in catalog, then swaps in catalog + your additions from the server
  const [tunes, setTunes] = useState<Tune[]>(catalogTunes);
  const [query, setQuery] = useState('');
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const selectedId = selectedProp !== undefined ? selectedProp : ownSelected;
  const setSelectedId = (id: string | null) => (onSelect ? onSelect(id) : setOwnSelected(id));
  const wide = useWide();
  const [playerOpen, setPlayerOpen] = useState(false);

  const loadTunes = useCallback(() => {
    return fetch('/api/tunes')
      .then(res => res.json())
      .then(json => {
        if (Array.isArray(json.tunes)) setTunes(json.tunes);
      })
      .catch(() => {}); // keep the built-in catalog
  }, []);

  useEffect(() => {
    loadTunes();
  }, [loadTunes]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tunes.filter(t => {
      if (era !== 'all' && t.era !== era) return false;
      return !q || t.title.toLowerCase().includes(q) || (t.composer ?? '').toLowerCase().includes(q);
    });
  }, [tunes, query, era]);

  const selected = selectedId ? tunes.find(t => t.id === selectedId) : undefined;

  const subtitle = selected
    ? [selected.composer, detailsLine(selected), selected.bars ? `${selected.bars}-bar form` : '', selected.era ? ERA_LABEL[selected.era] : '']
        .filter(Boolean)
        .join(' · ')
    : null;

  // The tune's detail: shown beside the grid on wide screens, in a sheet on narrow ones
  const detail = selected && (
    <>
      <Button onClick={() => setPlayerOpen(true)} disabled={!selected.recordings.length} className="self-start pointer-coarse:h-11">
        <Disc3 aria-hidden />
        Open player
      </Button>
              {selected.note && (
                <p className="rounded-inset bg-muted px-3 py-2 text-sm text-muted-foreground">{selected.note}</p>
              )}
              {!!selected.guessed?.length && (
                <p className="rounded-inset bg-muted px-3 py-2 text-sm text-muted-foreground">
                  Added by you. The {selected.guessed.map(f => GUESS_LABEL[f] ?? f).join(', ')}{' '}
                  {selected.guessed.length > 1 ? 'are' : 'is'} the coach&apos;s guess from the video title. No chord changes
                  yet.
                </p>
              )}
              <div className="flex flex-col gap-1.5">
                <Thumbnail key={selected.id} tune={selected} className="mx-auto max-w-64" />
                {selected.albumArt && (
                  <small className="text-center text-muted-foreground">
                    {selected.albumArt.album} · {selected.albumArt.artist}
                  </small>
                )}
              </div>

              <section className="flex flex-col gap-2">
                <h3>Goal</h3>
                <GoalButton key={selected.id} target={{ tuneId: selected.id }} />
              </section>

              <section className="flex flex-col gap-2">
                <h3>Practice items for this tune</h3>
                {log.some(e => e.forTune === selected.id) ? (
                  <ul className="flex flex-col gap-1">
                    {log
                      .filter(e => e.forTune === selected.id)
                      .map(e => (
                        <li key={e.id} className="rounded-inset border border-border px-3 py-1.5 text-sm">
                          {e.topic}
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    None yet. Set it as a goal to pick practice items worked out from its chords.
                  </p>
                )}
              </section>

              {selected.concepts.length > 0 && (
                <section className="flex flex-col gap-2">
                  <h3>Uses</h3>
                  <div className="flex flex-wrap gap-1">
                    {selected.concepts.map(id => {
                      const name = getConcept(id)?.name ?? id;
                      return onOpenConcept ? (
                        <Button key={id} size="xs" variant="outline" onClick={() => onOpenConcept(id)}>
                          {name}
                        </Button>
                      ) : (
                        <Badge key={id} variant="outline">
                          {name}
                        </Badge>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="flex flex-col gap-2">
                <h3>Recordings</h3>
                {selected.recordings.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No recordings yet.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {selected.recordings.map((rec, i) => (
                      <li key={`${rec.youtubeId}-${i}`} className="text-sm">
                        <a
                          href={`https://www.youtube.com/watch?v=${rec.youtubeId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-foreground underline underline-offset-4 hover:text-foreground/70"
                        >
                          {rec.artist}
                          <ExternalLink className="size-3" aria-hidden />
                        </a>
                        <span className="text-muted-foreground">
                          {[
                            '',
                            rec.year,
                            rec.instrumentation,
                            rec.annotated && 'synced timings',
                            rec.source === 'user' && 'added by you',
                          ]
                            .filter((v, j) => j === 0 || v)
                            .join(' · ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="sr-only">Tunes</h2>
      <div className={cn('grid gap-4', selected && wide && 'lg:grid-cols-[1fr_24rem]')}>
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-60 flex-1 flex-col gap-1.5">
                <CardTitle>Tunes</CardTitle>
                <CardDescription>
                  {tunes.length} jazz tunes to learn. Keys are written pitch for Eb alto.
                </CardDescription>
              </div>
              <AddFromYouTube
                onAdded={id => {
                  loadTunes().then(() => setSelectedId(id));
                }}
              />
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search tunes or composers…"
                aria-label="Search tunes"
                className={cn(inputClass, 'sm:max-w-xs')}
              />
              <div className="flex flex-wrap gap-1" role="group" aria-label="Era">
                {ERAS.map(e => (
                  <Button
                    key={e.value}
                    size="xs"
                    variant={era === e.value ? 'secondary' : 'ghost'}
                    aria-pressed={era === e.value}
                    onClick={() => setEra(e.value)}
                  >
                    {e.label}
                  </Button>
                ))}
              </div>
            </div>
            {visible.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tunes match.</p>
            ) : (
              <ul className={GRID}>
                {visible.map(tune => (
                  <li key={tune.id}>
                    <TuneTile
                      tune={tune}
                      isGoal={goalTunes.has(tune.id)}
                      selected={tune.id === selectedId}
                      onSelect={() => setSelectedId(tune.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
            <small className="text-muted-foreground">
              {tuneCatalog.attribution
                .split(/(?<=\.) /)
                .filter(s => /^(Tune metadata|Further tunes|Album art)/.test(s))
                .join(' ')}
            </small>
          </CardContent>
        </Card>

        {selected && wide && (
          // Stays in view under the sticky top bar while the grid scrolls; a detail taller than
          // the screen scrolls inside the card, with the tune's title and Close held at its top
          <Card
            role="complementary"
            aria-label="Tune details"
            className="sticky top-20 max-h-[calc(100dvh-6rem)] self-start"
          >
            <CardHeader className="shrink-0">
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-col gap-1.5">
                  <CardTitle>{selected.title}</CardTitle>
                  <CardDescription>{subtitle}</CardDescription>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={() => setSelectedId(null)}>
                  <X aria-hidden />
                </Button>
              </div>
            </CardHeader>
            {/* Keyed by tune, so opening another one starts at its top */}
            <CardContent key={selected.id} className="flex min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain">
              {detail}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Tablets and phones: the same detail as a sheet over the grid */}
      <Dialog open={!!selected && !wide} onOpenChange={o => !o && setSelectedId(null)}>
        <DialogContent className="flex max-h-[90vh] flex-col gap-4 sm:max-w-lg">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>{subtitle}</DialogDescription>
              </DialogHeader>
              <div className="-mx-1 flex min-h-0 flex-col gap-5 overflow-y-auto px-1">{detail}</div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* The tune player outside a session: listen, loop and work the ladder any time */}
      <Dialog open={playerOpen && !!selected} onOpenChange={setPlayerOpen}>
        <DialogContent className="flex h-[92vh] max-w-none flex-col gap-4 sm:max-w-5xl">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription>Listen, loop and learn it. Progress counts toward your goal.</DialogDescription>
              </DialogHeader>
              <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
                <TunePlayer key={selected.id} tuneId={selected.id} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
