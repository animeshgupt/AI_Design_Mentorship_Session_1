// The guided stages inside a tune step: Sing and Melody by ear are broken into a few short tasks, one
// at a time, and the app sets the bars and the speed for each. Nothing here is stored.

import type { Span } from './tuneLadder';

export type Stage = { how: string; bars: Span; rate: number };

const named = (p: Span) => (p.startBar === p.endBar ? `bar ${p.startBar}` : `bars ${p.startBar}–${p.endBar}`);

/** The stages of a step over `part`; none for the steps that are one task already. */
export function guideStages(rung: string, part: Span | null): Stage[] {
  if (!part || (rung !== 'sing' && rung !== 'melody')) return [];
  const length = part.endBar - part.startBar + 1;
  const mid = part.startBar + Math.ceil(length / 2) - 1;
  // Half of a very short part isn't a phrase
  const halves = length < 4 ? [part] : [{ startBar: part.startBar, endBar: mid }, { startBar: mid + 1, endBar: part.endBar }];
  const whole = named(part);
  const listen: Stage = { how: `Listen to ${whole} twice, horn down.`, bars: part, rate: 1 };
  if (rung === 'sing')
    return [
      listen,
      ...halves.map(bars => ({ how: `Sing ${named(bars)} with the recording, 3 times.`, bars, rate: 1 })),
      ...(halves.length > 1 ? [{ how: `Sing ${whole} all the way through.`, bars: part, rate: 1 }] : []),
    ];
  return [
    listen,
    { how: `Sing ${named(halves[0])} with the recording, 3 times.`, bars: halves[0], rate: 1 },
    { how: `Find ${named(halves[0])} on your horn, at half speed.`, bars: halves[0], rate: 0.5 },
    ...halves.slice(1).map(bars => ({ how: `Do the same with ${named(bars)}: sing, then find them on your horn.`, bars, rate: 0.5 })),
    { how: `Play ${whole} with the recording, at full speed.`, bars: part, rate: 1 },
  ];
}
