import { cn } from "@/lib/utils"

/** One of a set: a box whose inner square springs in when chosen. */
function Radio({ className, tone = "primary", ...props }: Omit<React.ComponentProps<"input">, "type"> & { tone?: "primary" | "urgent" }) {
  return (
    <input
      type="radio"
      data-slot="radio"
      className={cn(
        "relative size-[18px] shrink-0 cursor-pointer appearance-none rounded-md border border-muted-foreground/50 bg-card transition-colors duration-200 outline-none before:absolute before:inset-[3px] before:scale-0 before:rounded-[3px] before:transition-[scale] before:duration-300 before:ease-spring checked:before:scale-100 motion-reduce:before:transition-none",
        tone === "urgent" ? "before:bg-urgent checked:border-urgent" : "before:bg-primary checked:border-primary",
        className
      )}
      {...props}
    />
  )
}

export { Radio }
