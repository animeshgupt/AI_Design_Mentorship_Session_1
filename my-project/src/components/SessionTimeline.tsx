import { useState, useSyncExternalStore } from 'react';
import { CornerDownRight, PlayCircle, X } from 'lucide-react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button } from '@/components/ui/button';
import { Stepper } from '@/components/ui/stepper';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RatingPips } from '@/components/HomeWidgets';
import type { PracticeLogEntry } from '@/lib/notion';
import { cn } from '@/lib/utils';
import TimeBar from '@/components/TimeBar';
import { MaterialIcons } from '@/components/MaterialsCheck';
import type { Material } from '@/lib/materials';
import { PART_LABEL, type SessionPart } from '@/lib/sessionParts';
import { itemToAdjust, planCards, splitTitle, type PlanCard } from '@/lib/tuneDrills';
import { shownTitle } from '@/lib/notation';

/** One row of cards: they share the width while they fit, and scroll sideways once they don't.
 *  Runs to the edges of the tile or sheet (20px padding), so a cut-off card shows there is more.
 *  The 4px above and below is room for the cards' outlines, not extra spacing.
 *  On a phone they're a list instead, one card under the other, and the sheet scrolls. */
export const CARD_ROW =
  'relative -mx-5 -my-1 flex gap-3 overflow-x-auto overscroll-x-contain px-5 py-1 scroll-px-5 max-sm:flex-col max-sm:overflow-visible';
export const ROW_CARD = 'min-w-0 flex-[1_0_13rem] max-sm:flex-none';

// The same width where the cards turn into a list (Tailwind's max-sm), for dragging them
const PHONE = '(max-width: 639.98px)';
const watchPhone = (onChange: () => void) => {
  const mq = window.matchMedia(PHONE);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
};
const usePhone = () => useSyncExternalStore(watchPhone, () => window.matchMedia(PHONE).matches, () => false);

// A dragged card only moves sideways, and stays inside the visible row. Past the edge it would
// stretch the row, which then scrolls on forever into empty space.
const alongTheRow: Modifier = ({ transform, draggingNodeRect, scrollableAncestorRects: [row] }) => ({
  ...transform,
  x: draggingNodeRect && row
    ? Math.min(Math.max(transform.x, row.left - draggingNodeRect.left), row.right - draggingNodeRect.right)
    : transform.x,
  y: 0,
});

// The same for a phone's list: up and down only, inside the visible sheet
const alongTheList: Modifier = ({ transform, draggingNodeRect, scrollableAncestorRects: [sheet] }) => ({
  ...transform,
  x: 0,
  y: draggingNodeRect && sheet
    ? Math.min(Math.max(transform.y, sheet.top - draggingNodeRect.top), sheet.bottom - draggingNodeRect.bottom)
    : transform.y,
});

type TimelineBriefItem = {
  notionId: string;
  topic: string;
  minutes: number;
  why: string;
  isTechnique: boolean;
  variation?: string;
  part?: SessionPart;
};

type TimedItem = TimelineBriefItem & { start: number; end: number };

function formatClock(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = Math.round(totalMinutes % 60);
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** Item colour — matches the segment order of the time-split bar on the home screen. */
export function itemColor(index: number): string {
  return `var(--chart-${(index % 5) + 1})`;
}

function ItemControls({
  item,
  canRemove,
  onAdjustMinutes,
  onRemove,
}: {
  item: TimedItem;
  canRemove: boolean;
  onAdjustMinutes: (notionId: string, delta: number) => void;
  onRemove: (notionId: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Stepper
        less="Decrease minutes"
        more="Increase minutes"
        lessDisabled={item.minutes <= 1}
        onLess={() => onAdjustMinutes(item.notionId, -1)}
        onMore={() => onAdjustMinutes(item.notionId, 1)}
      >
        <span className="w-14 text-center text-xs font-medium tabular-nums text-foreground">
          {item.minutes} min
        </span>
      </Stepper>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${shownTitle(item.topic)}`}
        disabled={!canRemove}
        onClick={() => onRemove(item.notionId)}
      >
        <X />
      </Button>
    </div>
  );
}

function ItemBody({
  item,
  isWeakest,
  youtube,
}: {
  item: TimedItem;
  isWeakest: boolean;
  youtube: { url: string; title: string } | null;
}) {
  return (
    <>
      <span className="line-clamp-2 text-sm font-medium text-foreground" title={shownTitle(item.topic)}>{shownTitle(item.topic)}</span>
      <p className="line-clamp-3 text-xs text-muted-foreground" title={item.why}>{item.why}</p>
      {item.isTechnique && item.variation && (
        <p className="flex gap-1 text-xs text-primary">
          <CornerDownRight className="mt-0.5 size-3 shrink-0" aria-hidden />
          {item.variation}
        </p>
      )}
      {isWeakest && youtube && (
        // Guardrail (CLAUDE.md): the video is a candidate, not a confirmed match.
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Suggested — verify it matches {shownTitle(item.topic)}</span>
          <a
            href={youtube.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex gap-1 text-xs text-primary hover:underline"
          >
            <PlayCircle className="mt-0.5 size-3 shrink-0" aria-hidden />
            {youtube.title}
          </a>
        </div>
      )}
    </>
  );
}

// "2026-09-24" → "48 days ago" (local dates, so evening sessions count as the right day)
function lastPracticedLabel(dateKey: string): string {
  if (!dateKey) return 'Never';
  const [y, m, d] = dateKey.split('-').map(Number);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - new Date(y, m - 1, d).getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return `${days} days ago`;
}

// The numbers behind the plan's choice: rating, days since, times played
function ItemEvidence({ stats }: { stats: PracticeLogEntry }) {
  return (
    <span className="flex items-center gap-2 text-sm text-muted-foreground">
      {/* Rating as the bar visual only: its aria-label carries "Rated n of 5" */}
      {!!stats.selfRating && <RatingPips rating={stats.selfRating} />}
      {stats.lastPracticed ? lastPracticedLabel(stats.lastPracticed) : 'Never played'}
      {!!stats.timesPracticed && ` · played ${stats.timesPracticed === 1 ? 'once' : `${stats.timesPracticed} times`}`}
    </span>
  );
}

const neverPlayed = (stats?: PracticeLogEntry) => !!stats && !stats.timesPracticed && !stats.lastPracticed && !stats.selfRating;

/**
 * One card, under its bar: what to play, for which tune, how long. A tap opens the rest. While
 * editing it's the same card at the same size, with the controls that change the plan.
 */
function PlanCardView({
  card,
  cardCount,
  statsById,
  materials,
  editing,
  sortable,
  onOpen,
  onAdjustMinutes,
  onRemove,
}: {
  card: PlanCard<TimelineBriefItem>;
  cardCount: number;
  statsById: Record<string, PracticeLogEntry>;
  materials?: Record<string, Material[]>;
  editing: boolean;
  sortable: boolean;
  onOpen: () => void;
  onAdjustMinutes?: (notionId: string, delta: number) => void;
  onRemove?: (notionId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    disabled: !sortable,
  });
  const { what, tune } = splitTitle(card.items[0].topic);
  const title = card.drillsFor ? `${card.drillsFor} drills` : what;
  const name = card.drillsFor ? title : shownTitle(card.items[0].topic);
  // "E aeolian": a scale's mode already says it's a scale
  const detail = card.drillsFor ? card.items.map(i => splitTitle(i.topic).what.replace(/ scale$/, '')).join(', ') : tune;
  const unplayed = card.items.filter(i => neverPlayed(statsById[i.notionId])).length;
  // Only what's missing: the rest is there when you start
  const missing = card.items.flatMap(i => materials?.[i.notionId] ?? []).filter(m => !m.ready);
  const change = (delta: 1 | -1) => onAdjustMinutes?.(itemToAdjust(card.items, delta), delta);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(ROW_CARD, 'flex flex-col gap-5 max-sm:flex-row max-sm:gap-3', isDragging && 'relative z-10')}
    >
      <TimeBar part={card.part} />
      <div
        className={cn(
          'group/card relative flex flex-1 flex-col gap-1 rounded-inset bg-muted/40 p-4 ring-1 max-sm:min-w-0 max-sm:py-3 ring-border',
          !editing && 'transition-colors hover:bg-muted/70',
          // Lifted look while dragging
          isDragging && 'bg-muted shadow-lg ring-primary'
        )}
      >
        {sortable && (
          // Grab bar centred on the top edge (like a mobile sheet handle), inside the card's own padding so
          // nothing moves. Drag only from here, so the buttons work normally and touch can still scroll the
          // page. The button is a bigger hit area than the visible bar; touch-none stops the browser treating
          // the drag as a scroll.
          <button
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Reorder ${name} — drag, or press space then use arrow keys`}
            className={cn(
              'absolute top-0 left-1/2 flex h-5 w-16 -translate-x-1/2 touch-none justify-center rounded-control pt-1.5 focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none pointer-coarse:h-7 pointer-coarse:w-20',
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            )}
          >
            <span
              className={cn(
                'h-1 w-8 rounded-full transition-colors',
                isDragging ? 'bg-primary' : 'bg-border group-hover/card:bg-muted-foreground/50'
              )}
            />
          </button>
        )}
        <span className="sr-only">{PART_LABEL[card.part]}</span>
        <h3 className="line-clamp-2 text-base leading-snug text-foreground" title={title}>{title}</h3>
        {detail && (
          <p className="line-clamp-3 text-sm text-muted-foreground" title={detail}>
            {/* A II–V–I never breaks across lines */}
            {detail.split(/(II–V–I)/).map((t, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{t}</span> : t))}
          </p>
        )}
        {/* As tall as the stepper in both views (44px buttons on touch), so the card keeps its size */}
        <div className="mt-auto pt-3 max-sm:pt-0">
          <div className="flex h-9.5 items-center gap-2 pointer-coarse:h-11.5">
            {editing ? (
              <>
                <Stepper
                  less={`Decrease minutes for ${name}`}
                  more={`Increase minutes for ${name}`}
                  lessDisabled={card.minutes <= card.items.length}
                  onLess={() => change(-1)}
                  onMore={() => change(1)}
                >
                  <span className="min-w-12 text-center text-sm font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
                    {card.minutes} <span className="font-normal text-muted-foreground">min</span>
                  </span>
                </Stepper>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${name}`}
                  disabled={cardCount <= 1}
                  onClick={() => card.items.forEach(i => onRemove?.(i.notionId))}
                  className="-mr-3 ml-auto"
                >
                  <X />
                </Button>
              </>
            ) : (
              <>
                <span className="text-sm font-semibold tabular-nums">{card.minutes} min</span>
                {!!unplayed && (
                  <span className="shrink-0 rounded-control bg-muted px-2 text-sm text-foreground">
                    {unplayed === card.items.length ? 'New' : `${unplayed} new`}
                  </span>
                )}
                <MaterialIcons materials={missing} />
              </>
            )}
          </div>
        </div>
        {!editing && (
          // The whole card opens the details
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`Details for ${title}`}
            onClick={onOpen}
            className="absolute inset-0 rounded-inset outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        )}
      </div>
    </li>
  );
}

/** Why each item is in the plan, and how it has gone so far. */
function CardDetails({ card, statsById }: { card: PlanCard<TimelineBriefItem>; statsById: Record<string, PracticeLogEntry> }) {
  const { what, tune } = splitTitle(card.items[0].topic);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{card.drillsFor ? `${card.drillsFor} drills` : what}</DialogTitle>
        <DialogDescription>
          {!card.drillsFor && tune ? `${tune} · ` : ''}
          {card.minutes} min
        </DialogDescription>
      </DialogHeader>
      <ul className="flex flex-col divide-y divide-border">
        {card.items.map(item => {
          const stats = statsById[item.notionId];
          return (
            <li key={item.notionId} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
              {card.drillsFor && (
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-base">{splitTitle(item.topic).what}</h3>
                  <span className="shrink-0 text-sm tabular-nums">{item.minutes} min</span>
                </div>
              )}
              {stats && <ItemEvidence stats={stats} />}
              <p>{item.why}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export default function SessionTimeline({
  items,
  weakestTopic,
  youtube,
  onAdjustMinutes,
  onRemove,
  onReorder,
  stats = [],
  materials,
  editing = false,
  orientation = 'vertical',
}: {
  items: TimelineBriefItem[];
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  onAdjustMinutes?: (notionId: string, delta: number) => void;
  onRemove?: (notionId: string) => void;
  /** Called with every item's ID in the new order (a tune's drills move together). Enables drag-to-reorder. */
  onReorder?: (ids: string[]) => void;
  /** Library entries (rating, last practiced, times played): in a horizontal card's details. */
  stats?: PracticeLogEntry[];
  /** What each item needs (notation, sheet music, video), by id: a horizontal card shows what's missing. */
  materials?: Record<string, Material[]>;
  /** Horizontal: show the controls that change the plan, on the same cards. */
  editing?: boolean;
  /** horizontal: one row of cards that scrolls sideways when they don't fit (the Session tile), or a list on a phone (its sheet). */
  orientation?: 'vertical' | 'horizontal';
}) {
  const phone = usePhone();
  const editable = !!(onAdjustMinutes && onRemove);
  const cards = planCards(items, stats);
  const statsById = Object.fromEntries(stats.map(e => [e.id, e]));
  const [open, setOpen] = useState<string | null>(null); // the card whose details are showing

  // Pointer covers mouse, pen and touch; the small distance means a plain click on the grip isn't a drag.
  // Keyboard: focus the grip, space to pick up, arrows to move, space to drop.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const timed: TimedItem[] = items.map((item, i) => {
    const start = items.slice(0, i).reduce((sum, prev) => sum + prev.minutes, 0);
    return { ...item, start, end: start + item.minutes };
  });

  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const at = (id: string | number) => cards.findIndex(c => c.id === id);
    onReorder?.(arrayMove(cards, at(active.id), at(over.id)).flatMap(c => c.items.map(i => i.notionId)));
  }

  if (orientation === 'horizontal') {
    const editCards = editing && editable;
    const canMove = editCards && !!onReorder && cards.length > 1;
    const openCard = cards.find(c => c.id === open);
    return (
      <>
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[phone ? alongTheList : alongTheRow]} onDragEnd={handleDragEnd}>
          <SortableContext items={cards.map(c => c.id)} strategy={phone ? verticalListSortingStrategy : horizontalListSortingStrategy}>
            {/* The extra room above is for the bars' glow, which the row would cut off */}
            <ol aria-label="Session items" className={cn(CARD_ROW, '-mt-2 pt-3')}>
              {cards.map(card => (
                <PlanCardView
                  key={card.id}
                  card={card}
                  cardCount={cards.length}
                  statsById={statsById}
                  materials={materials}
                  editing={editCards}
                  sortable={canMove}
                  onOpen={() => setOpen(card.id)}
                  onAdjustMinutes={onAdjustMinutes}
                  onRemove={onRemove}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
        <Dialog open={!!openCard} onOpenChange={o => !o && setOpen(null)}>
          <DialogContent className="bg-popover">{openCard && <CardDetails card={openCard} statsById={statsById} />}</DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <ol className="flex flex-col">
      {timed.map((item, i) => {
        const isLast = i === timed.length - 1;
        return (
          <li key={item.notionId} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className="mt-1 size-2.5 shrink-0 rounded-full bg-primary" />
              {!isLast && <span className="w-px flex-1 bg-border" />}
            </div>
            <div className={cn('flex flex-1 flex-col gap-1 pb-5')}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    {formatClock(item.start)}–{formatClock(item.end)}
                  </span>
                  {!editable && <span className="text-xs text-muted-foreground">{item.minutes} min</span>}
                </div>
                {editable && (
                  <ItemControls
                    item={item}
                    canRemove={items.length > 1}
                    onAdjustMinutes={onAdjustMinutes!}
                    onRemove={onRemove!}
                  />
                )}
              </div>
              <ItemBody item={item} isWeakest={item.topic === weakestTopic} youtube={youtube} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
