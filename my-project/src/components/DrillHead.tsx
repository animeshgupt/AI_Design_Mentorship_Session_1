'use client';

// The top of a drill: its name, what it's for (the tune, or that it's a recap) and the one line that says
// what to play. Everything you read once (why it's in the plan, keys learned) is behind the info button.

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AREA } from '@/components/itemLayout';

export default function DrillHead({ title, sub, play, info }: { title: string; sub?: string; play?: string; info: ReactNode }) {
  return (
    <div className={AREA.head}>
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-2xl text-balance text-foreground">
          {/* A II–V–I stays in one piece when the title wraps */}
          {title.replace(/(?<=ii)[–-]V[–-](?=I)/i, m => `\u2060${m[0]}\u2060V\u2060${m[2]}\u2060`)}
        </h2>
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="About this drill" />}>
            <Info aria-hidden />
          </PopoverTrigger>
          <PopoverContent aria-label="About this drill" className="flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
            {info}
          </PopoverContent>
        </Popover>
      </div>
      {sub && <p className="text-base text-muted-foreground">{sub}</p>}
      {play && <p className="mt-3 text-base text-pretty short:md:mt-2">{play}</p>}
    </div>
  );
}
