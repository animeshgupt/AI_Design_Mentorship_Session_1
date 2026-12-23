import { CornerDownRight, Minus, PlayCircle, Plus, X } from 'lucide-react';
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
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button } from '@/components/ui/button';
import { RatingPips } from '@/components/HomeWidgets';
import type { PracticeLogEntry } from '@/lib/notion';
import { cn } from '@/lib/utils';
import { MaterialIcons } from '@/components/MaterialsCheck';
import type { Material } from '@/lib/materials';
import { PART_LABEL, partColor, partOf, type SessionPart } from '@/lib/sessionParts';
import { shownTitle } from '@/lib/notation';

/** One row of cards: they share the width while they fit, and scroll sideways once they don't.
 *  Runs to the edges of the tile or sheet (20px padding), so a cut-off card shows there is more.
 *  The 4px above and below is room for the cards' outlines, not extra spacing. */
export const CARD_ROW = 'relative -mx-5 -my-1 flex gap-3 overflow-x-auto overscroll-x-contain px-5 py-1 scroll-px-5';
export const ROW_CARD = 'min-w-0 flex-[1_0_13rem]';

// A dragged card only moves sideways, and stays inside the visible row. Past the edge it would
// stretch the row, which then scrolls on forever into empty space.
const alongTheRow: Modifier = ({ transform, draggingNodeRect, scrollableAncestorRects: [row] }) => ({
  ...transform,
  x: draggingNodeRect && row
    ? Math.min(Math.max(transform.x, row.left - draggingNodeRect.left), row.right - draggingNodeRect.right)
    : transform.x,
  y: 0,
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
      <div className="flex items-center overflow-hidden rounded-control border border-input">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Decrease minutes"
          disabled={item.minutes <= 1}
          onClick={() => onAdjustMinutes(item.notionId, -1)}
          className="rounded-none pointer-coarse:size-11"
        >
          <Minus />
        </Button>
        <span className="w-14 text-center text-xs font-medium tabular-nums text-foreground">
          {item.minutes} min
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Increase minutes"
          onClick={() => onAdjustMinutes(item.notionId, 1)}
          className="rounded-none pointer-coarse:size-11"
        >
          <Plus />
        </Button>
      </div>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={`Remove ${shownTitle(item.topic)}`}
        disabled={!canRemove}
        onClick={() => onRemove(item.notionId)}
        className="rounded-control pointer-coarse:size-11 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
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

// The numbers behind the plan's choice — the same three it ranks by (rating → days since → times played).
// The AI's one-line reason stays available as a tooltip and on the session screen.
function ItemEvidence({ stats, why }: { stats: PracticeLogEntry; why: string }) {
  const last = stats.lastPracticed ? lastPracticedLabel(stats.lastPracticed) : 'Never played';
  const playedLabel = stats.timesPracticed ? `played ${stats.timesPracticed} times` : 'not played yet';
  // Never played: one word, not three ways of saying it
  if (!stats.timesPracticed && !stats.lastPracticed && !stats.selfRating) {
    return (
      <div className="text-sm text-muted-foreground" title={why}>
        New
        <span className="sr-only">. Why it&apos;s in today&apos;s plan: {why}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 text-sm" title={why}>
      {/* Rating as the bar visual only — its aria-label carries "Rated n of 5" */}
      {!!stats.selfRating && <RatingPips rating={stats.selfRating} />}
      <span className="text-muted-foreground">
        {last} ·{' '}
        {stats.timesPracticed ? (
          <span className="tabular-nums" title={playedLabel} aria-label={playedLabel}>
            {stats.timesPracticed}×
          </span>
        ) : (
          playedLabel
        )}
      </span>
      <span className="sr-only">Why it&apos;s in today&apos;s plan: {why}</span>
    </div>
  );
}

function HorizontalCard({
  item,
  index,
  itemCount,
  stats,
  materials,
  onAdjustMinutes,
  onRemove,
  sortable,
}: {
  item: TimedItem;
  index: number;
  itemCount: number;
  stats?: PracticeLogEntry;
  materials?: Material[];
  onAdjustMinutes?: (notionId: string, delta: number) => void;
  onRemove?: (notionId: string) => void;
  sortable: boolean;
}) {
  const editable = !!(onAdjustMinutes && onRemove);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.notionId,
    disabled: !sortable,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        ROW_CARD,
        'group/card relative flex flex-col gap-3 rounded-inset bg-muted/40 p-4 ring-1 ring-border',
        // Extra top room for the grab bar so it doesn't crowd the header
        sortable && 'pt-6',
        // Lifted look while dragging, and keep it above its neighbours
        isDragging && 'z-10 bg-muted shadow-lg ring-primary'
      )}
    >
      {sortable && (
        // Grab bar centred on the top edge (like a mobile sheet handle) — drag only from here, so the
        // buttons work normally and touch can still scroll the page. The button is a bigger hit area
        // than the visible bar; touch-none stops the browser treating the drag as a scroll.
        <button
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${shownTitle(item.topic)} — drag, or press space then use arrow keys`}
          className={cn(
            'absolute top-0 left-1/2 flex h-5 w-16 -translate-x-1/2 touch-none items-center justify-center rounded-control focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none pointer-coarse:h-7 pointer-coarse:w-20',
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

      {/* Header: step number, part, quiet remove in the corner */}
      <div className="flex items-center gap-2">
        <span
          className="flex size-6 shrink-0 items-center justify-center rounded-full bg-background text-xs font-semibold text-foreground tabular-nums"
          style={{ boxShadow: `0 0 0 2px ${partColor(partOf(item))}` }}
        >
          {index + 1}
        </span>
        {/* Which of the session's four parts this is: warm-up, technique, new material, fun */}
        <span className="text-sm font-semibold text-muted-foreground">{PART_LABEL[partOf(item)]}</span>
        {editable && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${shownTitle(item.topic)}`}
            disabled={itemCount <= 1}
            onClick={() => onRemove!(item.notionId)}
            className="-mr-1.5 ml-auto text-muted-foreground hover:bg-destructive/10 hover:text-destructive pointer-coarse:size-11"
          >
            <X />
          </Button>
        )}
      </div>

      {/* What it is, and the evidence for including it — enough to trust or swap it */}
      {/* Fixed two-line title block so every card's content starts and ends at the same place.
          Deliberate exception to the h3 ramp size: card titles in a 5-up grid need to fit. */}
      <h3 className="line-clamp-2 min-h-[2lh] text-base leading-snug text-foreground" title={shownTitle(item.topic)}>
        {shownTitle(item.topic)}
      </h3>
      {(stats || !!materials?.length) && (
        <div className="flex items-start gap-2">
          {stats && <ItemEvidence stats={stats} why={item.why} />}
          <MaterialIcons materials={materials ?? []} />
        </div>
      )}

      {/* Footer — compact minutes, pinned to the bottom so it lines up across cards */}
      <div className="mt-auto flex items-center border-t border-border pt-3">
        {editable ? (
          <div className="flex items-center overflow-hidden rounded-control bg-background ring-1 ring-input">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Decrease minutes for ${shownTitle(item.topic)}`}
              disabled={item.minutes <= 1}
              onClick={() => onAdjustMinutes!(item.notionId, -1)}
              className="rounded-none pointer-coarse:size-11"
            >
              <Minus />
            </Button>
            <span className="min-w-16 text-center text-sm font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
              {item.minutes} <span className="font-normal text-muted-foreground">min</span>
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Increase minutes for ${shownTitle(item.topic)}`}
              onClick={() => onAdjustMinutes!(item.notionId, 1)}
              className="rounded-none pointer-coarse:size-11"
            >
              <Plus />
            </Button>
          </div>
        ) : (
          <span className="text-sm font-semibold tabular-nums">{item.minutes} min</span>
        )}
      </div>
    </li>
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
  orientation = 'vertical',
}: {
  items: TimelineBriefItem[];
  weakestTopic: string;
  youtube: { url: string; title: string } | null;
  onAdjustMinutes?: (notionId: string, delta: number) => void;
  onRemove?: (notionId: string) => void;
  /** Called with the dragged item's ID and the ID of the item it was dropped on. Enables drag-to-reorder. */
  onReorder?: (activeId: string, overId: string) => void;
  /** Library entries (rating, last practiced, sessions, minutes) — shown on each horizontal card. */
  stats?: PracticeLogEntry[];
  /** What each item needs (notation, sheet music, video), by id: icons on each horizontal card. */
  materials?: Record<string, Material[]>;
  /** horizontal: one row of cards that scrolls sideways when they don't fit (the Session tile and sheet). */
  orientation?: 'vertical' | 'horizontal';
}) {
  const editable = !!(onAdjustMinutes && onRemove);
  const sortable = !!onReorder && items.length > 1;
  const statsById = Object.fromEntries(stats.map(e => [e.id, e]));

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
    if (over && active.id !== over.id) onReorder?.(String(active.id), String(over.id));
  }

  if (orientation === 'horizontal') {
    return (
      <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[alongTheRow]} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map(i => i.notionId)} strategy={horizontalListSortingStrategy}>
          <ol aria-label="Session items" className={CARD_ROW}>
            {timed.map((item, i) => (
              <HorizontalCard
                key={item.notionId}
                item={item}
                index={i}
                itemCount={items.length}
                stats={statsById[item.notionId]}
                materials={materials?.[item.notionId]}
                onAdjustMinutes={onAdjustMinutes}
                onRemove={onRemove}
                sortable={sortable}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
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
