import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// Every button in the app is one of these. Pick by what the button does, never by how it should look,
// and don't restyle one with className (layout such as w-full or ml-auto is fine).
//
//   default      blue: the main thing to do here. At most one per card, dialog or bar
//   outline      any other action, a choice, or an on/off switch
//   ghost        quiet: cancel, dismiss, show more, and icon-only tools
//   destructive  red: the tap that loses something
//
//   lg (48px)       the screen's one big action, and the practice bar
//   default (40px)  everywhere else
//   sm (36px)       inside rows, notices and headers, and chips
//   icon, icon-sm, icon-lg   the same heights, square. On touch screens nothing is under 44px (globals.css)
//   round (64px)    the practice bar's timer only: an icon over small numbers, inside a ring
//
// A chip or a switch is an outline button with aria-pressed (or aria-current="step"): "on" is always
// the blue tint. One of a few views is a Segmented, a number you nudge is a Stepper.
const on =
  "aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:hover:bg-primary/15 aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:text-primary aria-[current=step]:hover:bg-primary/15"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-control border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all duration-200 ease-spring outline-none select-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline: `border-input bg-card text-foreground hover:bg-muted aria-expanded:bg-muted ${on}`,
        ghost:
          "text-muted-foreground hover:bg-foreground/5 hover:text-foreground aria-expanded:bg-foreground/5 aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
      },
      size: {
        default: "h-10 gap-1.5 px-4",
        sm: "h-9 min-w-9 gap-1.5 px-3",
        lg: "h-12 gap-2 px-6 [&_svg:not([class*='size-'])]:size-5",
        icon: "size-10",
        "icon-sm": "size-9",
        "icon-lg": "size-12 [&_svg:not([class*='size-'])]:size-5",
        round: "size-16 flex-col gap-1 rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/** A link inside text, whether it goes somewhere (a) or opens something here (button). */
const textLink =
  "rounded-sm text-foreground underline underline-offset-4 outline-none hover:text-foreground/70 focus-visible:ring-2 focus-visible:ring-ring"

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants, textLink }
