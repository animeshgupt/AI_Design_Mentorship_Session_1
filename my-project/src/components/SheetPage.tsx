'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

// Each half shows a little more than half the page, so a staff at the middle is whole in one of them
const HALF = 0.54;

/**
 * An attached page, as large as its box allows. A tall page in a wide box is shown as two halves
 * side by side (top, then bottom) on a wide screen, which reads larger than the whole page and still fits the screen.
 */
export default function SheetPage({ src, alt }: { src: string; alt: string }) {
  const [ratio, setRatio] = useState(0); // height ÷ width, once it has loaded
  const tall = ratio > 1.1;

  return (
    <div className="@container">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        onLoad={e => setRatio(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)}
        className={cn('w-full', tall ? 'landscape:@2xl:hidden' : 'max-h-[max(20rem,calc(100dvh-var(--practice-bar-h,7rem)-17rem))] object-contain')}
      />
      {tall && (
        <div
          className="mx-auto hidden grid-cols-2 gap-px bg-border landscape:@2xl:grid"
          // No taller than the screen: the width follows from the height there is
          style={{ maxWidth: `max(36rem, calc((100dvh - var(--practice-bar-h, 7rem) - 17rem) * ${2 / (ratio * HALF)}))` }}
        >
          {(['top', 'bottom'] as const).map(half => (
            <div key={half} className="relative overflow-hidden bg-background" style={{ aspectRatio: 1 / (ratio * HALF) }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={`${alt}, ${half} half`} className={cn('absolute inset-x-0 w-full', half === 'top' ? 'top-0' : 'bottom-0')} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
