import { CalendarClock, MapPin } from "lucide-react";
import Link from "next/link";

import { formatDate, formatLkr } from "@/lib/format";

import { bookingModeLabels } from "../types";
import type { BookingSummaryView } from "../views";
import { BookingStatusBadge } from "./booking-display";

/** Booking cards linking to `${hrefBase}/{id}`; used by customers and technicians. */
export function BookingList({ bookings, hrefBase }: { bookings: BookingSummaryView[]; hrefBase: string }) {
  return (
    <ul className="space-y-3">
      {bookings.map((b) => (
        <li key={b.id}>
          <Link
            href={`${hrefBase}/${b.id}`}
            className="block rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none sm:p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold tracking-wide text-primary uppercase">{bookingModeLabels[b.mode]}</p>
                <h3 className="mt-0.5 font-semibold break-words text-foreground">{b.title}</h3>
                <p className="text-sm text-muted-foreground">{b.serviceName}</p>
              </div>
              <BookingStatusBadge status={b.status} />
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" aria-hidden="true" />
                {b.city}, {b.district}
              </span>
              {b.agreedTotalLkr !== null ? (
                <span>Agreed {formatLkr(b.agreedTotalLkr)}</span>
              ) : b.mode !== "quote_online" ? (
                <span>Visit fee {b.inspectionFeeLkr > 0 ? formatLkr(b.inspectionFeeLkr) : "free"}</span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="size-4" aria-hidden="true" />
                Updated {formatDate(b.updatedAt)}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
