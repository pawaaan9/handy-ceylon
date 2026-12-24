"use client"

import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/** A square that fills from its middle while the tick draws itself. */
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group/check peer relative flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-sm border border-muted-foreground/50 bg-card transition-[border-color,scale] duration-200 outline-none group-has-disabled/field:opacity-50 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-90 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-checked:border-primary",
        className
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 scale-0 rounded-[3px] bg-primary transition-[scale] duration-300 ease-spring group-data-checked/check:scale-100 motion-reduce:transition-none"
      />
      <CheckboxPrimitive.Indicator forceMount data-slot="checkbox-indicator" className="relative">
        <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 fill-none stroke-white stroke-[2.5]">
          <path
            d="M3.2 8.6 6.6 12 12.8 4.6"
            pathLength={1}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="opacity-0 transition-[stroke-dashoffset] duration-300 [stroke-dasharray:1] [stroke-dashoffset:1] group-data-checked/check:opacity-100 group-data-checked/check:delay-75 group-data-checked/check:[stroke-dashoffset:0] motion-reduce:transition-none"
          />
        </svg>
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

/** One option of a "pick any" list, as a box that lights up. */
function CheckTile({
  children,
  className,
  ...props
}: Omit<React.ComponentProps<typeof CheckboxPrimitive.Root>, "children"> & { id: string; children: React.ReactNode }) {
  return (
    <label
      htmlFor={props.id}
      className={cn(
        "flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-sm font-medium text-muted-foreground transition-colors duration-200 select-none hover:border-primary/40 hover:text-foreground has-data-checked:border-primary/60 has-data-checked:bg-brand-soft has-data-checked:text-foreground",
        className
      )}
    >
      <span className="min-w-0 break-words">{children}</span>
      <Checkbox {...props} />
    </label>
  )
}

export { Checkbox, CheckTile }
