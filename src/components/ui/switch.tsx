import { Check, X } from "lucide-react"

import { cn } from "@/lib/utils"

type SwitchProps = Omit<React.ComponentProps<"input">, "type" | "role" | "size">

/**
 * On/off switch: a flat box with a square knob that springs across, stretches
 * while pressed and turns its cross into a tick. A real checkbox underneath,
 * so it works in ordinary forms and without JavaScript.
 */
function Switch({ className, ...props }: SwitchProps) {
  return (
    <span data-slot="switch" className={cn("group/switch relative inline-flex h-6 w-11 shrink-0", className)}>
      <input
        type="checkbox"
        role="switch"
        className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer appearance-none rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed"
        {...props}
      />
      <span
        aria-hidden="true"
        className="absolute inset-0 rounded-md border border-muted-foreground/50 bg-muted transition-colors duration-300 peer-checked:border-primary peer-checked:bg-primary peer-disabled:opacity-50 peer-aria-invalid:border-destructive"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[3px] left-[3px] flex h-[18px] w-[18px] items-center justify-center rounded-sm bg-muted-foreground text-white transition-[translate,width,background-color,color] duration-300 ease-spring peer-checked:translate-x-5 peer-checked:bg-white peer-checked:text-primary peer-active:w-[23px] peer-checked:peer-active:translate-x-[15px] motion-reduce:transition-none"
      >
        <X className="absolute size-3 stroke-3 transition-[opacity,rotate] duration-300 group-has-checked/switch:rotate-90 group-has-checked/switch:opacity-0" />
        <Check className="absolute size-3 -rotate-90 stroke-3 opacity-0 transition-[opacity,rotate] duration-300 group-has-checked/switch:rotate-0 group-has-checked/switch:opacity-100" />
      </span>
    </span>
  )
}

/** A box with a sentence on the left and a switch on the right. Clicking anywhere on it switches. */
function SwitchRow({ label, hint, className, ...props }: SwitchProps & { label: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-between gap-4 rounded-md border bg-card px-3.5 py-2.5 text-sm transition-colors duration-300 hover:border-primary/40 has-checked:border-primary/50 has-checked:bg-brand-soft has-disabled:cursor-not-allowed",
        className
      )}
    >
      <span className="min-w-0">
        <span className="block font-medium text-foreground">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch {...props} />
    </label>
  )
}

export { Switch, SwitchRow }
