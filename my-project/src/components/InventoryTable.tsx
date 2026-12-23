'use client';

import { useEffect, useRef } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PracticeLogEntry } from '@/lib/notion';
import { cn } from '@/lib/utils';
import { getConcept, getPattern } from '@/lib/library';
import { currentPattern } from '@/lib/progression';
import { shownTitle } from '@/lib/notation';

// The table of practice items on the Practice items page: history, rating and notes are
// display only; rowActions adds the page's Edit / Delete.
// Your own items are the norm, so only other sources get a tag
const shownSource = (item: PracticeLogEntry) => (item.source === 'Me' ? '' : item.source);

export function ItemsTable({
  items,
  onOpenConcept,
  highlightId,
  rowActions,
}: {
  items: PracticeLogEntry[];
  // Clicking a concept chip opens that concept in Foundations
  onOpenConcept?: (conceptId: string) => void;
  // An item to scroll to and mark, e.g. when arriving from a concept's "Your practice items"
  highlightId?: string;
  rowActions?: (item: PracticeLogEntry) => React.ReactNode; // Edit / Delete
}) {
  const highlightRef = useRef<HTMLTableRowElement>(null);

  // Bring the highlighted item into view once it's on screen
  useEffect(() => {
    if (highlightId && items.some(i => i.id === highlightId)) {
      highlightRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [highlightId, items]);

  return (
      <div className="max-h-[32rem] overflow-y-auto rounded-inset border border-border">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-card">
            <TableRow>
              <TableHead className="whitespace-normal">Topic</TableHead>
              <TableHead className="text-right">Times</TableHead>
              <TableHead className="text-right">Minutes</TableHead>
              <TableHead>Last practiced</TableHead>
              <TableHead>Rating</TableHead>
              <TableHead className="whitespace-normal">Notes</TableHead>
              {rowActions && <TableHead><span className="sr-only">Actions</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item, i) => (
              <TableRow
                key={item.id}
                ref={item.id === highlightId ? highlightRef : undefined}
                aria-current={item.id === highlightId ? 'true' : undefined}
                className={cn(i % 2 === 1 && 'bg-muted/30', item.id === highlightId && 'bg-primary/10')}
              >
                <TableCell className="max-w-[18rem] min-w-[12rem] whitespace-normal">
                  <div className="flex flex-col gap-1.5">
                    <span className="font-medium">{shownTitle(item.topic)}</span>
                    {(shownSource(item) || item.concepts?.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1">
                        {shownSource(item) && (
                          <Badge variant="secondary" className="font-normal">
                            {item.source}
                          </Badge>
                        )}
                        {item.concepts?.map(id => {
                          const name = getConcept(id)?.name.split(' (')[0] ?? id;
                          return onOpenConcept ? (
                            <Button key={id} size="sm" variant="outline" onClick={() => onOpenConcept(id)}>
                              {name}
                            </Button>
                          ) : (
                            <Badge key={id} variant="outline">
                              {name}
                            </Badge>
                          );
                        })}
                      </div>
                    )}
                    {getPattern(currentPattern(item) ?? undefined) && (
                      <small className="text-muted-foreground">
                        {getPattern(currentPattern(item) ?? undefined)!.name}
                      </small>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-right text-muted-foreground">{item.timesPracticed}</TableCell>
                <TableCell className="text-right text-muted-foreground">{item.totalMinutes}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {item.lastPracticed}
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {item.selfRating ? (
                    <span aria-label={`${item.selfRating} out of 5`}>
                      {'★'.repeat(item.selfRating)}
                      <span className="text-muted-foreground">{'☆'.repeat(5 - item.selfRating)}</span>
                    </span>
                  ) : null}
                </TableCell>
                <TableCell className="min-w-[12rem] whitespace-normal text-muted-foreground">
                  {item.notes}
                </TableCell>
                {rowActions && <TableCell className="whitespace-nowrap">{rowActions(item)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
  );
}
