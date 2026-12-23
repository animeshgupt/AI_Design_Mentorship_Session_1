'use client';

// The pre-session check on today's plan: items missing the notation, sheet music or video they
// need, each with a way to fix it before you start. It never blocks Start session.

import { useRef, useState } from 'react';
import { ExternalLink, Image as ImageIcon, ImagePlus, Music, Video } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { materialKey, type Material, type MaterialKind, type MissingMaterial } from '@/lib/materials';
import { uploadSheetMusic } from '@/lib/sheetUpload';
import { shownTitle } from '@/lib/notation';

// The same icons as the session player's tabs
const ICON: Record<MaterialKind, typeof Music> = { notation: Music, sheet: ImageIcon, video: Video };

/** On a plan card: an icon for each thing the item needs, amber when it's missing. */
export function MaterialIcons({ materials }: { materials: Material[] }) {
  if (!materials.length) return null;
  return (
    <span className="ml-auto flex h-6 shrink-0 items-center gap-2">
      {materials.map(m => {
        const Icon = ICON[m.kind];
        const label = m.ready ? m.label : `No ${m.label.toLowerCase()}`;
        return (
          <span key={m.kind} role="img" aria-label={label} title={label} className={m.ready ? 'text-muted-foreground' : 'text-warning'}>
            <Icon className="size-4" aria-hidden />
          </span>
        );
      })}
    </span>
  );
}

export function MissingMaterials({
  missing,
  onAdded,
  onOpenTune,
  onNotNeeded,
}: {
  missing: MissingMaterial[];
  onAdded: (notionId: string, url: string) => void;
  onOpenTune: (tuneId: string) => void;
  onNotNeeded: (m: MissingMaterial) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  if (!missing.length) return null;

  async function upload(file: File) {
    const id = target.current;
    if (!id) return;
    setBusy(id);
    setError(null);
    try {
      onAdded(id, await uploadSheetMusic(id, file));
    } catch (e) {
      setError({ id, text: (e as Error).message || 'Upload failed' });
    } finally {
      setBusy(null);
    }
  }

  return (
    // Outlined buttons: Start session stays the only filled one
    <ul className="flex flex-col gap-2" aria-label="Missing for this session">
      <li className="hidden">
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          aria-label="Sheet music image"
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) upload(file);
            e.target.value = '';
          }}
        />
      </li>
      {missing.map(m => {
        const Icon = ICON[m.kind];
        const { fix } = m;
        return (
          <li key={materialKey(m)} className="flex flex-wrap items-center justify-between gap-2 rounded-inset bg-muted px-3 py-2 text-sm">
            <span className="flex min-w-0 items-start gap-2">
              <Icon className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <span className="min-w-0">
                <span className="font-medium">{shownTitle(m.topic)}</span>
                <span className="block text-muted-foreground">{m.message}</span>
                {error?.id === m.notionId && (
                  <span className="block text-destructive" role="alert">
                    {error.text}
                  </span>
                )}
              </span>
            </span>
            <span className="flex gap-1">
              {fix?.type === 'upload' && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={!!busy}
                  className="pointer-coarse:h-11"
                  onClick={() => {
                    target.current = m.notionId;
                    fileInput.current?.click();
                  }}
                >
                  <ImagePlus aria-hidden />
                  {busy === m.notionId ? 'Uploading…' : 'Add sheet music'}
                </Button>
              )}
              {fix?.type === 'tune' && (
                <Button size="xs" variant="outline" className="pointer-coarse:h-11" onClick={() => onOpenTune(fix.tuneId)}>
                  Open tune
                </Button>
              )}
              {fix?.type === 'search' && (
                <a href={fix.url} target="_blank" rel="noopener noreferrer" className={cn(buttonVariants({ size: 'xs', variant: 'outline' }), 'pointer-coarse:h-11')}>
                  Find a video
                  <ExternalLink aria-hidden />
                </a>
              )}
              <Button size="xs" variant="ghost" disabled={busy === m.notionId} className="pointer-coarse:h-11" onClick={() => onNotNeeded(m)}>
                {fix ? 'Not needed' : 'Got it'}
              </Button>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
