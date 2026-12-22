'use client';

import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Answers to a question the coach asks, one tap each. The last one lets you type your own. */
export default function AnswerButtons({
  options,
  onPick,
  onOwn,
  disabled = false,
}: {
  options: string[];
  onPick: (answer: string, index: number) => void;
  onOwn: () => void;
  disabled?: boolean;
}) {
  const wide = 'h-auto wrap-anywhere min-h-11 w-full justify-start rounded-control px-4 py-2 text-left text-sm whitespace-normal';
  return (
    <div role="group" aria-label="Answers" className="flex w-full flex-col gap-1.5">
      {options.map((o, i) => (
        <Button key={o} variant="outline" disabled={disabled} onClick={() => onPick(o, i)} className={wide}>
          {o}
        </Button>
      ))}
      <Button variant="outline" disabled={disabled} onClick={onOwn} className={wide}>
        <Pencil aria-hidden />
        My own answer
      </Button>
    </div>
  );
}
