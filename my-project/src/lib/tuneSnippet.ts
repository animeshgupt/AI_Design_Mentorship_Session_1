// The short listen on a tune's cover (Tunes › a tune): which part of the recording it plays.

export const SNIPPET_SECONDS = 30;

type Timing = { bars: number[]; sections?: { name: string; bar: number }[] };

/**
 * Where the snippet starts, in whole seconds: a moment before the first head (the melody), so it
 * skips long intros and still catches a pickup. The start of the video when that isn't known.
 */
export function snippetStart(timing: Timing | null | undefined): number {
  const head = timing?.sections?.find(s => /head|theme|ensemble/i.test(s.name));
  const at = head && timing?.bars[head.bar];
  return at ? Math.max(0, Math.floor(at - 1)) : 0;
}
