'use client';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type TodayItem = {
  topic: string;
  minutesPracticed: number;
  selfRating: number;
};

export default function TodayRecap({
  items,
  onGenerateAnother,
}: {
  items: TodayItem[];
  onGenerateAnother: () => void;
}) {
  const totalMinutes = items.reduce((sum, i) => sum + i.minutesPracticed, 0);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base">Today&apos;s Practice</CardTitle>
            <CardDescription>Nice work — here&apos;s what you covered today</CardDescription>
          </div>
          <Badge variant="outline">
            {items.length} item{items.length === 1 ? '' : 's'} · {totalMinutes} min
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-3">
          {items.map((item, i) => (
            <div
              key={i}
              className="flex items-center justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0"
            >
              <span className="text-sm font-medium text-foreground">{item.topic}</span>
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-xs text-muted-foreground">{item.minutesPracticed} min</span>
                <span className="text-xs text-muted-foreground">
                  {'★'.repeat(item.selfRating)}
                  {'☆'.repeat(5 - item.selfRating)}
                </span>
              </div>
            </div>
          ))}

          <Button variant="outline" size="sm" onClick={onGenerateAnother} className="w-fit mt-1">
            Generate Another Session
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
