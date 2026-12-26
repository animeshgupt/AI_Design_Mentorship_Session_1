// How a session item's card is laid out. Two columns: everything you read about it and the controls for
// playing it on the left; on the right the notes, with whatever changes them (keys, tabs, Replace image)
// right above (the owner). A phone stacks them, with the notes right after the title and the explanation last,
// so you can play without scrolling. An attached page or a video needs more width, so on an upright
// iPad it goes under the words (WIDE_GRID).
// The coaches fill the areas themselves (their wrapper is `contents`), so the card has one grid.
// Areas space themselves with margins, not a grid gap, so an item without tabs has no hole. The title
// runs beside the tabs' row and the next one, so that row has a set height (TABS_ROW), or none.
// 18.75rem is what Score me, Hear it and Loop need side by side; an 820px iPad keeps two bars a line.

export const ITEM_GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-0 [grid-template-areas:'head'_'tabs'_'now'_'music'_'side'_'text'] @2xl:grid-cols-[18.75rem_minmax(0,1fr)] @2xl:grid-rows-[var(--tabs-row)_auto_auto_auto_1fr] @2xl:gap-x-4 @2xl:[grid-template-areas:'head_tabs'_'head_music'_'text_music'_'now_music'_'side_music'] @4xl:grid-cols-[20rem_minmax(0,1fr)] @4xl:gap-x-8";
export const WIDE_GRID =
  "grid grid-cols-[minmax(0,1fr)] gap-0 [grid-template-areas:'head'_'text'_'tabs'_'music'_'side'] @4xl:grid-cols-[20rem_minmax(0,1fr)] @4xl:grid-rows-[var(--tabs-row)_auto_auto_1fr] @4xl:gap-x-8 @4xl:[grid-template-areas:'head_tabs'_'head_music'_'text_music'_'side_music']";
export const TABS_ROW = { shown: '[--tabs-row:3rem] pointer-coarse:[--tabs-row:3.5rem]', none: '[--tabs-row:0px]' };
export const AREA = {
  head: '[grid-area:head]',
  text: 'mt-4 @2xl:mt-2 [grid-area:text]',
  tabs: 'mt-4 self-start justify-self-start @2xl:mt-0 [grid-area:tabs]',
  wideTabs: 'mt-4 self-start justify-self-start @4xl:mt-0 [grid-area:tabs]',
  now: 'mt-3 @2xl:mt-4 short:md:mt-3 [grid-area:now]', // the drill you're on, and news about it
  music: 'mt-3 flex min-w-0 flex-col gap-3 @2xl:mt-0 [grid-area:music]',
  wideMusic: 'mt-4 flex min-w-0 flex-col gap-3 @4xl:mt-0 [grid-area:music]',
  side: 'mt-4 short:md:mt-3 [grid-area:side]',
};
