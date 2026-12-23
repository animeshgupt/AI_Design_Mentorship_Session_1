// How a session item's card is laid out. Wide: what to do and today's keys on the left; what you
// read on the right, with its controls under it. Narrow: title, keys, notes, controls, stacked.
// The coaches fill the areas themselves (their wrapper is `contents`), so the card has one grid.
// Areas space themselves with margins, not a grid gap, so an item without keys or tabs has no hole.

export const ITEM_GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-0 [grid-template-areas:'head'_'tabs'_'keys'_'music'_'side'] @4xl:grid-cols-[18rem_minmax(0,1fr)] @4xl:grid-rows-[auto_auto_1fr_auto] @4xl:gap-x-8 @4xl:[grid-template-areas:'head_music'_'tabs_music'_'keys_music'_'keys_side']";
export const AREA = {
  head: '[grid-area:head]',
  tabs: 'mt-5 [grid-area:tabs]',
  keys: 'mt-5 [grid-area:keys]',
  music: 'mt-5 min-w-0 @4xl:mt-0 [grid-area:music]',
  side: 'mt-4 [grid-area:side]',
};
