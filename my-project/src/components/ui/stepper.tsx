"use client"

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react"
import { Minus, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const HOLD_DELAY_MS = 400
const HOLD_REPEAT_MS = 110

/** One tap is one step; keep pressing and it keeps stepping. */
function useHold(step: () => void, disabled?: boolean) {
  const latest = useRef(step)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const held = useRef(false) // the press already stepped, so the click that ends it doesn't

  useEffect(() => {
    latest.current = step
  })

  // At the end of the range the button is disabled and stops hearing the pointer
  useEffect(() => {
    if (disabled) clearTimeout(timer.current)
  }, [disabled])
  useEffect(() => () => clearTimeout(timer.current), [])

  return {
    onPointerDown(e: PointerEvent) {
      held.current = false
      if (e.button !== 0) return
      const repeat = () => {
        held.current = true
        latest.current()
        timer.current = setTimeout(repeat, HOLD_REPEAT_MS)
      }
      clearTimeout(timer.current)
      timer.current = setTimeout(repeat, HOLD_DELAY_MS)
    },
    onPointerUp: () => clearTimeout(timer.current),
    onPointerLeave: () => clearTimeout(timer.current),
    onPointerCancel: () => clearTimeout(timer.current),
    onClick() {
      if (!held.current) latest.current()
      held.current = false
    },
  }
}

/** A number you nudge: minus, the value, plus, in one outlined box. The box shapes the corners. */
export function Stepper({
  less,
  more,
  onLess,
  onMore,
  lessDisabled,
  moreDisabled,
  plain,
  className,
  children,
}: {
  less: string // accessible name of the minus, e.g. "Decrease tempo"
  more: string
  onLess: () => void
  onMore: () => void
  lessDisabled?: boolean
  moreDisabled?: boolean
  plain?: boolean // no box, and practice-bar size: for a big number read from the stand
  className?: string
  children: ReactNode // the value
}) {
  const minus = useHold(onLess, lessDisabled)
  const plus = useHold(onMore, moreDisabled)
  const size = plain ? "icon-lg" : "icon-sm"
  const shape = plain ? "max-sm:size-11" : "rounded-none"
  return (
    <div className={cn("flex w-fit items-center", !plain && "overflow-hidden rounded-control border border-input bg-card", className)}>
      <Button variant="ghost" size={size} aria-label={less} disabled={lessDisabled} className={shape} {...minus}>
        <Minus aria-hidden />
      </Button>
      {children}
      <Button variant="ghost" size={size} aria-label={more} disabled={moreDisabled} className={shape} {...plus}>
        <Plus aria-hidden />
      </Button>
    </div>
  )
}
