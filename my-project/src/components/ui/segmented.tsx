import type { ComponentProps } from "react"

import { cn } from "@/lib/utils"

// One of a few views or settings, always one picked: a grey track with a white thumb. It is as tall
// as a default button, so the two line up in a row. The picked segment is the one with aria-current,
// aria-checked or aria-pressed. The tabs in tabs.tsx share this look.
const segmentedTrack =
  "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-control bg-secondary p-0.5"

const segment =
  "inline-flex min-h-9 shrink-0 items-center whitespace-nowrap justify-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] px-3 text-sm font-medium text-muted-foreground outline-none transition duration-200 ease-spring hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] pointer-coarse:min-h-11 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

const thumb = "bg-card text-foreground shadow-sm dark:bg-foreground/15"

function Segmented({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="segmented" className={cn(segmentedTrack, className)} {...props} />
}

function Segment({ className, ...props }: ComponentProps<"button">) {
  const on = [props["aria-current"], props["aria-checked"], props["aria-pressed"]].some(v => v && v !== "false")
  return <button type="button" data-slot="segment" className={cn(segment, on && thumb, className)} {...props} />
}

export { Segmented, Segment, segmentedTrack, segment, thumb }
