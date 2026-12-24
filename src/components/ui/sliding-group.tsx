"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/** Classes for one option of a SlidingGroup. It carries its own colour until the moving highlight is in place. */
export const slidingItem = (active: boolean) =>
  cn(
    "relative z-10 flex shrink-0 items-center justify-center rounded-sm font-medium whitespace-nowrap transition-colors duration-300 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
    active ? "bg-primary text-primary-foreground group-data-ready/slide:bg-transparent" : "text-muted-foreground hover:text-foreground"
  )

/**
 * A box of options with a highlight that glides to the chosen one. Mark the
 * chosen option with `data-active`; `active` is its key, so the group knows when to move.
 */
export function SlidingGroup({ active, className, children, ...props }: React.ComponentProps<"div"> & { active: string | null }) {
  const list = React.useRef<HTMLDivElement>(null)
  const highlight = React.useRef<HTMLSpanElement>(null)
  const placed = React.useRef(false)

  const place = React.useCallback((animate: boolean) => {
    const box = list.current
    const mark = highlight.current
    if (!box || !mark) return
    const chosen = box.querySelector<HTMLElement>("[data-active=true]")
    mark.style.opacity = chosen ? "1" : "0"
    if (chosen) {
      if (!animate) mark.style.transition = "none"
      mark.style.width = `${chosen.offsetWidth}px`
      mark.style.transform = `translateX(${chosen.offsetLeft}px)`
      if (!animate) {
        void mark.offsetWidth // apply the jump before movement is allowed again
        mark.style.transition = ""
      }
      // On a phone the row scrolls sideways: keep the chosen option in sight.
      const scroller = box.parentElement
      if (scroller && scroller.scrollWidth > scroller.clientWidth)
        scroller.scrollTo({ left: chosen.offsetLeft - (scroller.clientWidth - chosen.offsetWidth) / 2, behavior: animate ? "smooth" : "instant" })
    }
    box.dataset.ready = ""
  }, [])

  React.useLayoutEffect(() => {
    place(placed.current)
    placed.current = true
  }, [active, place])

  React.useEffect(() => {
    const box = list.current
    if (!box) return
    // Fonts arriving or the window changing size: follow without gliding.
    let width = box.offsetWidth
    const watch = new ResizeObserver(() => {
      if (box.offsetWidth === width) return
      width = box.offsetWidth
      place(false)
    })
    watch.observe(box)
    return () => watch.disconnect()
  }, [place])

  return (
    <div ref={list} data-slot="sliding-group" className={cn("group/slide relative inline-flex gap-0.5 rounded-md border bg-card p-0.5", className)} {...props}>
      <span
        ref={highlight}
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0.5 left-0 rounded-sm bg-primary opacity-0 transition-[transform,width] duration-300 ease-glide motion-reduce:transition-none"
      />
      {children}
    </div>
  )
}
