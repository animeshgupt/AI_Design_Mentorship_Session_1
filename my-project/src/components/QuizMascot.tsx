// The quiz's character: a blue note, cut out like the stickers on the streak calendar. Its mood
// follows the quiz: asking, right, wrong, and sunglasses once today's set is done.

import { cn } from '@/lib/utils';

export type Mood = 'ask' | 'right' | 'wrong' | 'done';

const INK = 'fill-none stroke-neutral-900 stroke-3 [stroke-linecap:round] [stroke-linejoin:round]';

/** The note's outline, drawn twice: once wide and white (the sticker's cut edge), once in blue. */
function Note({ className }: { className: string }) {
  return (
    <g className={className}>
      <ellipse cx="42" cy="80" rx="34" ry="27" transform="rotate(-12 42 80)" />
      <path d="M66 18a5 5 0 0 1 10 0c1 13 21 17 19 39-.4 4-5 4.500-6 1-2-7-7-11-13-12v32h-10z" />
    </g>
  );
}

function Face({ mood }: { mood: Mood }) {
  if (mood === 'right') {
    return (
      <>
        <path className={INK} d="M23 76q5-8 10 0M46 74q5-8 10 0" />
        <path className="fill-neutral-900" d="M30 84q10 3 20-1q-1 12-10 12.500q-8 0-10-11.500z" />
      </>
    );
  }
  if (mood === 'done') {
    return (
      <>
        <path className="fill-neutral-900" d="M13 71l53-6 .5 5q1 11-10 12-9 1-11.500-8l-5 .6q-1 10-10.500 11-10 1-12-9z" />
        <path className="fill-none stroke-white/70 stroke-2 [stroke-linecap:round]" d="M22 75l5 5M49 72l5 5" />
        <path className={INK} d="M33 92q9 4 17-4" />
      </>
    );
  }
  const wrong = mood === 'wrong';
  return (
    <>
      <g className="motion-safe:animate-blink [transform-box:fill-box] origin-center">
        <ellipse className="fill-white" cx="29" cy="75" rx="7.500" ry="9" />
        <ellipse className="fill-white" cx="51" cy="73" rx="7.500" ry="9" />
        <circle className="fill-neutral-900" cx={wrong ? 28 : 31} cy={wrong ? 79 : 77} r="4" />
        <circle className="fill-neutral-900" cx={wrong ? 50 : 53} cy={wrong ? 77 : 75} r="4" />
      </g>
      {wrong ? (
        <>
          <path className={INK} d="M20 65l9-4M50 59l10 2" />
          <path className={INK} d="M35 94q6-6 13-1" />
        </>
      ) : (
        <path className={INK} d="M34 90q8 5 15-2" />
      )}
    </>
  );
}

export function QuizMascot({ mood, className }: { mood: Mood; className?: string }) {
  return (
    // The key replays the reaction when the mood changes
    <span
      key={mood}
      aria-hidden
      className={cn('block shrink-0 -rotate-4', mood === 'right' && 'animate-hop', mood === 'wrong' && 'animate-shake', mood === 'done' && 'animate-hop', className)}
    >
      <svg viewBox="0 4 104 110" className="size-full overflow-visible drop-shadow-[0_2px_3px_rgb(0_0_0/0.25)]">
        <Note className="fill-white stroke-white stroke-[9] [stroke-linejoin:round]" />
        <Note className="fill-chart-2" />
        <Face mood={mood} />
      </svg>
    </span>
  );
}
