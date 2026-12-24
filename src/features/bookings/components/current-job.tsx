import { ArrowRight, ClipboardPen, HandCoins, Hammer, MapPin, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { IconTile, Meter, type TileTone } from "@/components/app-shell/dashboard-kit";
import { Button } from "@/components/ui/button";
import { routes } from "@/config/site";

import { bookingModeLabels } from "../types";
import type { BookingSummaryView } from "../views";
import { bookingStage, nextStepText } from "./booking-display";

const steps: { icon: LucideIcon; tone: TileTone; title: string; text: string }[] = [
  { icon: ClipboardPen, tone: "primary", title: "Describe the job", text: "Add photos and choose when it suits you." },
  { icon: HandCoins, tone: "sand", title: "Approve the price", text: "Nothing starts until you say yes to it." },
  { icon: Hammer, tone: "leaf", title: "Get it fixed", text: "Follow the technician here, step by step." },
];

/** The job a customer most likely came to check on, or how it all works when there is none. */
export function CurrentJob({ job, others }: { job: BookingSummaryView | undefined; others: number }) {
  if (!job) {
    return (
      <section className="flex flex-col rounded-lg border bg-card p-4 sm:p-5">
        <h2 className="text-base font-semibold text-foreground">How it works</h2>
        <ol className="mt-4 flex flex-1 flex-col justify-between gap-4">
          {steps.map((s, i) => (
            <li key={s.title} className="flex items-start gap-3">
              <IconTile icon={s.icon} tone={s.tone} />
              <span>
                <span className="block text-sm font-semibold text-foreground">
                  {i + 1}. {s.title}
                </span>
                <span className="block text-sm text-muted-foreground">{s.text}</span>
              </span>
            </li>
          ))}
        </ol>
        <Button asChild variant="outline" className="mt-5 w-full">
          <Link href={routes.newRequest}>Start a request</Link>
        </Button>
      </section>
    );
  }
  const stage = bookingStage(job);
  return (
    <section className="flex flex-col rounded-lg border bg-card p-4 sm:p-5">
      <p className="text-[11px] leading-4 font-semibold tracking-[0.12em] text-primary uppercase">{bookingModeLabels[job.mode]}</p>
      <h2 className="mt-1 text-base font-semibold break-words text-foreground">{job.title}</h2>
      <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
        <MapPin className="size-4 shrink-0" aria-hidden="true" />
        {job.city}, {job.district}
      </p>
      <div className="mt-4">
        <Meter
          value={stage.index + 1}
          max={stage.count}
          tone="urgent"
          label="Job progress"
          note={
            <>
              Step {stage.index + 1} of {stage.count}: <span className="font-semibold text-foreground">{stage.label}</span>
            </>
          }
        />
      </div>
      <p className="mt-4 flex-1 rounded-md bg-sand/50 px-3.5 py-3 text-sm text-foreground">{nextStepText(job.status, "customer", job.mode)}</p>
      <Button asChild className="mt-4 w-full">
        <Link href={`/customer/bookings/${job.id}`}>
          Open this job
          <ArrowRight data-icon="inline-end" aria-hidden="true" />
        </Link>
      </Button>
      {others > 0 ? (
        <Link href="/customer/bookings?status=active" className="mt-3 text-center text-sm font-medium text-primary hover:underline">
          and {others} more in progress
        </Link>
      ) : null}
    </section>
  );
}
