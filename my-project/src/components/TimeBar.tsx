import { PART_LABEL, groupByPart, partColor, partOf, type SessionPart } from '@/lib/sessionParts';
import { cn } from '@/lib/utils';
import { shownTitle } from '@/lib/notation';

type BarItem = { notionId: string; topic: string; minutes: number; isTechnique: boolean; part?: SessionPart };

/** The session's time split: one segment per item, as wide as its minutes and coloured by part
 *  (warm-up, technique, new material, fun). Every gap is the same; colour alone marks the parts.
 *  A blurred copy underneath makes a very faint glow, so each segment glows in its own colour. */
export default function TimeBar({ items }: { items: BarItem[] }) {
  const segments = items.map(item => (
    <span
      key={item.notionId}
      title={`${shownTitle(item.topic)} · ${item.minutes} min`}
      className="h-full min-w-0 rounded-full"
      style={{ flex: `${item.minutes} 1 0`, background: partColor(partOf(item)) }}
    />
  ));
  const row = 'flex h-2 gap-1';
  return (
    // my-1 on top of the tile's own spacing: 20px above and below, the same as at the sides
    <div className="relative my-1">
      <div className={cn(row, 'pointer-events-none absolute inset-0 opacity-25 blur-md dark:opacity-35')} aria-hidden>{segments}</div>
      <div className={cn(row, 'relative')} aria-hidden>{segments}</div>
      <ol className="sr-only" aria-label="Time by part">
        {groupByPart(items).map((g, i) => (
          <li key={`${g.part}-${i}`}>
            {PART_LABEL[g.part]} {g.items.reduce((sum, { item }) => sum + item.minutes, 0)} min
          </li>
        ))}
      </ol>
    </div>
  );
}
