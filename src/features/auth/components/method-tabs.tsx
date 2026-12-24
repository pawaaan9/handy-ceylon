"use client";

import { Mail, Smartphone } from "lucide-react";

import { SlidingGroup, slidingItem } from "@/components/ui/sliding-group";
import { cn } from "@/lib/utils";

export type AuthMethod = "email" | "mobile";

const methods = [
  { id: "email", label: "Email", icon: Mail },
  { id: "mobile", label: "Mobile number", icon: Smartphone },
] as const;

/** Segmented control to switch between email and mobile sign-in. */
export function MethodTabs({ value, onChange }: { value: AuthMethod; onChange: (m: AuthMethod) => void }) {
  return (
    <SlidingGroup active={value} role="tablist" aria-label="Sign-in method" className="grid grid-cols-2">
      {methods.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`method-${id}`}
          aria-selected={value === id}
          aria-controls={`panel-${id}`}
          onClick={() => onChange(id)}
          data-active={value === id}
          className={cn(slidingItem(value === id), "h-9 gap-2 text-sm")}
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </button>
      ))}
    </SlidingGroup>
  );
}
