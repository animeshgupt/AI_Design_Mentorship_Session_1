// How a session item's card is laid out. Two columns: everything you read about it and every control
// on the left, only the notes on the right (Ani). A phone stacks them, with the notes right after the
// title and keys and the explanation last, so you can play without scrolling. An attached page or a
// video needs more width, so on an upright iPad it goes under the words (WIDE_GRID).
// The coaches fill the areas themselves (their wrapper is `contents`), so the card has one grid.
// Areas space themselves with margins, not a grid gap, so an item without keys or tabs has no hole.

export const ITEM_GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-0 [grid-template-areas:'head'_'tabs'_'keys'_'music'_'side'_'text'] @2xl:grid-cols-[17rem_minmax(0,1fr)] @2xl:grid-rows-[auto_auto_auto_auto_1fr] @2xl:gap-x-6 @2xl:[grid-template-areas:'head_music'_'text_music'_'tabs_music'_'keys_music'_'side_music'] @4xl:grid-cols-[20rem_minmax(0,1fr)] @4xl:gap-x-8";
export const WIDE_GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-0 [grid-template-areas:'head'_'text'_'tabs'_'keys'_'music'_'side'] @4xl:grid-cols-[20rem_minmax(0,1fr)] @4xl:grid-rows-[auto_auto_auto_auto_1fr] @4xl:gap-x-8 @4xl:[grid-template-areas:'head_music'_'text_music'_'tabs_music'_'keys_music'_'side_music']";
export const AREA = {
  head: '[grid-area:head]',
  text: 'mt-4 @2xl:mt-2 [grid-area:text]',
  tabs: 'mt-4 [grid-area:tabs]',
  keys: 'mt-3 @2xl:mt-4 short:md:mt-3 [grid-area:keys]',
  music: 'mt-3 min-w-0 @2xl:mt-0 [grid-area:music]',
  wideMusic: 'mt-4 min-w-0 @4xl:mt-0 [grid-area:music]',
  side: 'mt-4 short:md:mt-3 [grid-area:side]',
};
