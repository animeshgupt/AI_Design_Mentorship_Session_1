import type { ReactNode } from "react"
import { Minus, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** A number you nudge: minus, the value, plus, in one outlined box. The box shapes the corners. */
export function Stepper({
  less,
  more,
  onLess,
  onMore,
  lessDisabled,
  moreDisabled,
  className,
  children,
}: {
  less: string // accessible name of the minus, e.g. "Decrease tempo"
  more: string
  onLess: () => void
  onMore: () => void
  lessDisabled?: boolean
  moreDisabled?: boolean
  className?: string
  children: ReactNode // the value
}) {
  return (
    <div className={cn("flex w-fit items-center overflow-hidden rounded-control border border-input bg-card", className)}>
      <Button variant="ghost" size="icon-sm" aria-label={less} disabled={lessDisabled} onClick={onLess} className="rounded-none">
        <Minus aria-hidden />
      </Button>
      {children}
      <Button variant="ghost" size="icon-sm" aria-label={more} disabled={moreDisabled} onClick={onMore} className="rounded-none">
        <Plus aria-hidden />
      </Button>
    </div>
  )
}
