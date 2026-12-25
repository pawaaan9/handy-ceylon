import { CalendarClock, MapPin } from "lucide-react";
import Link from "next/link";

import { formatDate, formatLkr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useT } from "#i18n";

import { bookingModeLabels } from "../types";
import type { BookingSummaryView } from "../views";
import { BookingStatusBadge, bookingStage } from "./booking-display";
import { ModeTile } from "./mode-tile";

/** How far along a job is, as one small box per step. */
function StageBar({ booking }: { booking: BookingSummaryView }) {
  const t = useT();
  const { index, count, label } = bookingStage(booking);
  const done = booking.status === "completed";
  return (
    <div className="mt-3.5 flex items-center gap-3">
      <span className="flex flex-1 gap-1" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={cn("h-1.5 flex-1 rounded-[2px]", i < index || done ? "bg-primary" : i === index ? "bg-urgent" : "bg-muted")} />
        ))}
      </span>
      <span className="shrink-0 text-xs font-medium text-muted-foreground">
        {t.rich("<s>{label} · </s>Step {index} of {count}", { s: (text) => <span className="max-sm:sr-only">{text}</span> }, { label: t(label), index: index + 1, count })}
      </span>
    </div>
  );
}

/** Booking cards linking to `${hrefBase}/{id}`; used by customers and technicians. */
export function BookingList({ bookings, hrefBase }: { bookings: BookingSummaryView[]; hrefBase: string }) {
  const t = useT();
  return (
    <ul className="space-y-3">
      {bookings.map((b) => (
        <li key={b.id}>
          <Link
            href={`${hrefBase}/${b.id}`}
            className="block rounded-lg border bg-card p-4 transition-colors hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:p-5"
          >
            <div className="flex flex-wrap items-start gap-x-3.5 gap-y-2">
              <ModeTile mode={b.mode} className="size-10" />
              <div className="min-w-0 flex-1 basis-[60%] sm:basis-0">
                <p className="text-xs font-semibold tracking-wide text-primary uppercase">{t(bookingModeLabels[b.mode])}</p>
                <h2 className="mt-0.5 font-semibold break-words text-foreground">{b.title}</h2>
                <p className="text-sm text-muted-foreground">{t(b.serviceName)}</p>
              </div>
              <BookingStatusBadge status={b.status} />
            </div>
            {b.status === "cancelled" ? null : <StageBar booking={b} />}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden="true" />
                {b.city}, {t(b.district)}
              </span>
              {b.agreedTotalLkr !== null ? (
                <span>{t("Agreed {agreedTotal}", { agreedTotal: formatLkr(b.agreedTotalLkr) })}</span>
              ) : b.mode !== "quote_online" ? (
                <span>{t("Visit fee {inspectionFee}", { inspectionFee: b.inspectionFeeLkr > 0 ? formatLkr(b.inspectionFeeLkr) : t("free") })}</span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="size-4" aria-hidden="true" />
                {t("Updated {updatedAt}", { updatedAt: formatDate(b.updatedAt, t.locale) })}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
