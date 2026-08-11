'use client';

import { useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ChatInterface from '@/components/ChatInterface';
import type { PracticeLogEntry } from '@/lib/notion';
import type { PlanProposal } from '@/lib/planProposal';

export default function ChatOverlay({
  log,
  plan,
  onApplyProposal,
  title = 'Practice Chat',
  subtitle,
}: {
  log: PracticeLogEntry[];
  plan: string;
  onApplyProposal?: (proposal: PlanProposal) => void;
  title?: string;
  subtitle?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="lg:hidden">
      {!open && (
        <Button
          onClick={() => setOpen(true)}
          size="icon"
          aria-label="Open practice chat"
          className="fixed bottom-4 right-4 z-30 size-14 rounded-full shadow-lg"
        >
          <MessageCircle className="size-6" />
        </Button>
      )}

      {open && (
        <div className="fixed inset-0 z-40 flex flex-col bg-background">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex flex-col gap-0.5">
              <span className="font-heading text-base font-semibold tracking-wider uppercase">
                {title}
              </span>
              {subtitle && <span className="text-sm text-muted-foreground">{subtitle}</span>}
            </div>
            <Button variant="ghost" size="icon" aria-label="Close chat" onClick={() => setOpen(false)}>
              <X />
            </Button>
          </div>
          <div className="min-h-0 flex-1 p-4">
            <ChatInterface log={log} plan={plan} onApplyProposal={onApplyProposal} />
          </div>
        </div>
      )}
    </div>
  );
}
